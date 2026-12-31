import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import type { ProvenanceStatus } from '@/app/components/ProvenanceBadge';

/**
 * Seat ledger: case notes, wallet prints, and append-only tape pins.
 *
 * Same split as the user store. Postgres when DATABASE_URL is set.
 * A separate `.data/ledger.json` when it is not — local testing only.
 * Rows are scoped by userId. A missing row and another user's row
 * look the same to the caller.
 *
 * Prints store the number the person typed. There is no quality score
 * column, on purpose. Tape pins store a compact copy of feeds Cave
 * had already fetched. They are not edited in place.
 */

export const NOTE_CAP = 200;
export const PRINT_CAP = 500;
export const TAPE_CAP = 400;

export type PrintSide = 'YES' | 'NO' | 'UNKNOWN';
export type PrintUnit = 'USDC' | 'SHARES';

export interface CaseNote {
  id: string;
  userId: string;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface WalletPrint {
  id: string;
  userId: string;
  label: string;
  market: string;
  side: PrintSide;
  /** Canonical decimal the person typed. Not a float we recomputed. */
  size: string;
  unit: PrintUnit;
  /** When they say the print happened. */
  observedAt: string;
  note: string;
  /** When Cave stored the row. */
  createdAt: string;
}

export interface TapeMarket {
  question: string;
  outcome: string;
  probabilityPct: number;
  volume24hUsd: number;
}

export interface TapeHeadline {
  title: string;
  source: string;
  publishedAt: string | null;
}

export interface TapeQuote {
  pair: string;
  label: string;
  priceUsd: number;
  change24hPct: number | null;
}

export interface TapeSlice<T> {
  status: ProvenanceStatus;
  source: string;
  asOf: string | null;
  rows: T;
}

export interface TapePayload {
  version: 1;
  odds: TapeSlice<TapeMarket[]> & { shown: number };
  news: TapeSlice<TapeHeadline[]> & {
    overflow: number;
    failedSources: string[];
  };
  markets: TapeSlice<TapeQuote[]>;
}

export interface TapePin {
  id: string;
  userId: string;
  pinnedAt: string;
  payload: TapePayload;
}

export class LedgerError extends Error {
  constructor(message: 'notes-full' | 'prints-full' | 'tape-full' | 'user-not-found') {
    super(message);
    this.name = 'LedgerError';
  }
}

interface LedgerFile {
  notes: CaseNote[];
  prints: WalletPrint[];
  tape: TapePin[];
}

const DATA_DIR = path.join(process.cwd(), '.data');
const DATA_FILE = path.join(DATA_DIR, 'ledger.json');

let queue: Promise<unknown> = Promise.resolve();
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

function emptyFile(): LedgerFile {
  return { notes: [], prints: [], tape: [] };
}

async function readFileStore(): Promise<LedgerFile> {
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LedgerFile>;
    return {
      notes: Array.isArray(parsed.notes) ? parsed.notes : [],
      prints: Array.isArray(parsed.prints) ? parsed.prints : [],
      tape: Array.isArray(parsed.tape) ? parsed.tape : [],
    };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return emptyFile();
    throw err;
  }
}

async function writeFileStore(data: LedgerFile): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${DATA_FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2));
  await fs.rename(tmp, DATA_FILE);
}

function usePostgres(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

const LEDGER_SQL = `
CREATE TABLE IF NOT EXISTS cave_notes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT cave_notes_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS cave_notes_user_idx
  ON cave_notes (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS cave_prints (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  label TEXT NOT NULL,
  market TEXT NOT NULL,
  side TEXT NOT NULL,
  size TEXT NOT NULL,
  unit TEXT NOT NULL,
  observed_at TIMESTAMPTZ NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT cave_prints_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE,
  CONSTRAINT cave_prints_side_check CHECK (side IN ('YES', 'NO', 'UNKNOWN')),
  CONSTRAINT cave_prints_unit_check CHECK (unit IN ('USDC', 'SHARES'))
);
CREATE INDEX IF NOT EXISTS cave_prints_user_idx
  ON cave_prints (user_id, observed_at DESC);

CREATE TABLE IF NOT EXISTS cave_tape (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  pinned_at TIMESTAMPTZ NOT NULL,
  payload JSONB NOT NULL,
  CONSTRAINT cave_tape_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS cave_tape_user_idx
  ON cave_tape (user_id, pinned_at DESC);
`;

function sslConfig(connectionString: string): false | { rejectUnauthorized: boolean } {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    return false;
  }
  const sslmode = url.searchParams.get('sslmode')?.toLowerCase();
  if (sslmode === 'disable') return false;
  if (sslmode === 'no-verify') return { rejectUnauthorized: false };
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
    return sslmode ? { rejectUnauthorized: true } : false;
  }
  return { rejectUnauthorized: true };
}

const globalForLedger = globalThis as typeof globalThis & {
  caveLedgerPool?: Pool;
  caveLedgerReady?: Promise<void>;
};

function getPool(): Pool {
  if (!globalForLedger.caveLedgerPool) {
    const connectionString = process.env.DATABASE_URL!.trim();
    globalForLedger.caveLedgerPool = new Pool({
      connectionString,
      ssl: sslConfig(connectionString),
      max: 3,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return globalForLedger.caveLedgerPool;
}

async function ensureLedger(): Promise<void> {
  if (!globalForLedger.caveLedgerReady) {
    globalForLedger.caveLedgerReady = (async () => {
      const client = await getPool().connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock($1)', [82084]);
        await client.query(LEDGER_SQL);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    })().catch((err) => {
      globalForLedger.caveLedgerReady = undefined;
      throw err;
    });
  }
  return globalForLedger.caveLedgerReady;
}

async function withPg<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  await ensureLedger();
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const value = await fn(client);
    await client.query('COMMIT');
    return value;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function asPayload(value: unknown): TapePayload | null {
  const raw = typeof value === 'string' ? safeParse(value) : value;
  if (!raw || typeof raw !== 'object') return null;
  const payload = raw as TapePayload;
  if (payload.version !== 1 || !payload.odds || !payload.news || !payload.markets) return null;
  return payload;
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

interface NoteRow {
  id: string;
  user_id: string;
  title: string;
  body: string;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapNote(row: NoteRow): CaseNote {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    body: row.body,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

interface PrintRow {
  id: string;
  user_id: string;
  label: string;
  market: string;
  side: string;
  size: string;
  unit: string;
  observed_at: Date | string;
  note: string;
  created_at: Date | string;
}

function mapPrint(row: PrintRow): WalletPrint {
  return {
    id: row.id,
    userId: row.user_id,
    label: row.label,
    market: row.market,
    side: row.side === 'YES' || row.side === 'NO' ? row.side : 'UNKNOWN',
    size: row.size,
    unit: row.unit === 'SHARES' ? 'SHARES' : 'USDC',
    observedAt: toIso(row.observed_at),
    note: row.note,
    createdAt: toIso(row.created_at),
  };
}

interface TapeRow {
  id: string;
  user_id: string;
  pinned_at: Date | string;
  payload: unknown;
}

function mapTape(row: TapeRow): TapePin | null {
  const payload = asPayload(row.payload);
  if (!payload) return null;
  return {
    id: row.id,
    userId: row.user_id,
    pinnedAt: toIso(row.pinned_at),
    payload,
  };
}

export async function listNotes(userId: string): Promise<CaseNote[]> {
  if (usePostgres()) {
    return withPg(async (client) => {
      const result = await client.query<NoteRow>(
        `SELECT id, user_id, title, body, created_at, updated_at
           FROM cave_notes WHERE user_id = $1
           ORDER BY updated_at DESC, created_at DESC`,
        [userId],
      );
      return result.rows.map(mapNote);
    });
  }
  const data = await readFileStore();
  return data.notes
    .filter((n) => n.userId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.createdAt.localeCompare(a.createdAt));
}

export async function createNote(
  userId: string,
  input: { title: string; body: string },
): Promise<CaseNote> {
  const now = new Date().toISOString();
  const note: CaseNote = {
    id: randomUUID(),
    userId,
    title: input.title,
    body: input.body,
    createdAt: now,
    updatedAt: now,
  };
  if (usePostgres()) {
    await withPg(async (client) => {
      const count = await client.query<{ n: string }>(
        'SELECT count(*)::text AS n FROM cave_notes WHERE user_id = $1',
        [userId],
      );
      if (Number(count.rows[0]?.n ?? 0) >= NOTE_CAP) throw new LedgerError('notes-full');
      try {
        await client.query(
          `INSERT INTO cave_notes (id, user_id, title, body, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [note.id, note.userId, note.title, note.body, note.createdAt, note.updatedAt],
        );
      } catch (err) {
        if ((err as { code?: string }).code === '23503') throw new LedgerError('user-not-found');
        throw err;
      }
    });
    return note;
  }
  return withLock(async () => {
    const data = await readFileStore();
    const mine = data.notes.filter((n) => n.userId === userId);
    if (mine.length >= NOTE_CAP) throw new LedgerError('notes-full');
    data.notes.push(note);
    await writeFileStore(data);
    return note;
  });
}

export async function deleteNote(userId: string, id: string): Promise<boolean> {
  if (usePostgres()) {
    return withPg(async (client) => {
      const result = await client.query(
        'DELETE FROM cave_notes WHERE id = $1 AND user_id = $2',
        [id, userId],
      );
      return (result.rowCount ?? 0) > 0;
    });
  }
  return withLock(async () => {
    const data = await readFileStore();
    const before = data.notes.length;
    data.notes = data.notes.filter((n) => !(n.id === id && n.userId === userId));
    if (data.notes.length === before) return false;
    await writeFileStore(data);
    return true;
  });
}

export async function listPrints(userId: string): Promise<WalletPrint[]> {
  if (usePostgres()) {
    return withPg(async (client) => {
      const result = await client.query<PrintRow>(
        `SELECT id, user_id, label, market, side, size, unit, observed_at, note, created_at
           FROM cave_prints WHERE user_id = $1
           ORDER BY observed_at DESC, created_at DESC`,
        [userId],
      );
      return result.rows.map(mapPrint);
    });
  }
  const data = await readFileStore();
  return data.prints
    .filter((p) => p.userId === userId)
    .sort((a, b) => b.observedAt.localeCompare(a.observedAt) || b.createdAt.localeCompare(a.createdAt));
}

export async function createPrint(
  userId: string,
  input: {
    label: string;
    market: string;
    side: PrintSide;
    size: string;
    unit: PrintUnit;
    observedAt: string;
    note: string;
  },
): Promise<WalletPrint> {
  const row: WalletPrint = {
    id: randomUUID(),
    userId,
    label: input.label,
    market: input.market,
    side: input.side,
    size: input.size,
    unit: input.unit,
    observedAt: input.observedAt,
    note: input.note,
    createdAt: new Date().toISOString(),
  };
  if (usePostgres()) {
    await withPg(async (client) => {
      const count = await client.query<{ n: string }>(
        'SELECT count(*)::text AS n FROM cave_prints WHERE user_id = $1',
        [userId],
      );
      if (Number(count.rows[0]?.n ?? 0) >= PRINT_CAP) throw new LedgerError('prints-full');
      try {
        await client.query(
          `INSERT INTO cave_prints
             (id, user_id, label, market, side, size, unit, observed_at, note, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            row.id,
            row.userId,
            row.label,
            row.market,
            row.side,
            row.size,
            row.unit,
            row.observedAt,
            row.note,
            row.createdAt,
          ],
        );
      } catch (err) {
        if ((err as { code?: string }).code === '23503') throw new LedgerError('user-not-found');
        throw err;
      }
    });
    return row;
  }
  return withLock(async () => {
    const data = await readFileStore();
    if (data.prints.filter((p) => p.userId === userId).length >= PRINT_CAP) {
      throw new LedgerError('prints-full');
    }
    data.prints.push(row);
    await writeFileStore(data);
    return row;
  });
}

export async function deletePrint(userId: string, id: string): Promise<boolean> {
  if (usePostgres()) {
    return withPg(async (client) => {
      const result = await client.query(
        'DELETE FROM cave_prints WHERE id = $1 AND user_id = $2',
        [id, userId],
      );
      return (result.rowCount ?? 0) > 0;
    });
  }
  return withLock(async () => {
    const data = await readFileStore();
    const before = data.prints.length;
    data.prints = data.prints.filter((p) => !(p.id === id && p.userId === userId));
    if (data.prints.length === before) return false;
    await writeFileStore(data);
    return true;
  });
}

export async function listTape(userId: string, limit = TAPE_CAP): Promise<TapePin[]> {
  const cap = Math.min(Math.max(1, limit), TAPE_CAP);
  if (usePostgres()) {
    return withPg(async (client) => {
      const result = await client.query<TapeRow>(
        `SELECT id, user_id, pinned_at, payload
           FROM cave_tape WHERE user_id = $1
           ORDER BY pinned_at DESC
           LIMIT $2`,
        [userId, cap],
      );
      return result.rows.flatMap((row) => {
        const pin = mapTape(row);
        return pin ? [pin] : [];
      });
    });
  }
  const data = await readFileStore();
  return data.tape
    .filter((t) => t.userId === userId && asPayload(t.payload))
    .sort((a, b) => b.pinnedAt.localeCompare(a.pinnedAt))
    .slice(0, cap);
}

export async function createTapePin(userId: string, payload: TapePayload): Promise<TapePin> {
  const pin: TapePin = {
    id: randomUUID(),
    userId,
    pinnedAt: new Date().toISOString(),
    payload,
  };
  if (usePostgres()) {
    await withPg(async (client) => {
      const count = await client.query<{ n: string }>(
        'SELECT count(*)::text AS n FROM cave_tape WHERE user_id = $1',
        [userId],
      );
      if (Number(count.rows[0]?.n ?? 0) >= TAPE_CAP) throw new LedgerError('tape-full');
      try {
        await client.query(
          `INSERT INTO cave_tape (id, user_id, pinned_at, payload)
           VALUES ($1, $2, $3, $4::jsonb)`,
          [pin.id, pin.userId, pin.pinnedAt, JSON.stringify(pin.payload)],
        );
      } catch (err) {
        if ((err as { code?: string }).code === '23503') throw new LedgerError('user-not-found');
        throw err;
      }
    });
    return pin;
  }
  return withLock(async () => {
    const data = await readFileStore();
    if (data.tape.filter((t) => t.userId === userId).length >= TAPE_CAP) {
      throw new LedgerError('tape-full');
    }
    data.tape.push(pin);
    await writeFileStore(data);
    return pin;
  });
}
