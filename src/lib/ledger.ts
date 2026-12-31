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
 * column, on purpose. Tape pins are append-only. A pin freezes three
 * hands and does not mix them: source is the feed copy, with the status
 * it carried; cave records that no model reading was attached; you is
 * an optional line. A later fetch does not rewrite the pin.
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

/** A source slice is never MODEL. Inference is a different hand. */
export type SourceStatus = Exclude<ProvenanceStatus, 'MODEL'>;

export interface TapeSlice<T> {
  status: SourceStatus;
  source: string;
  asOf: string | null;
  rows: T;
}

export interface TapeHazard {
  id: string;
  kind: 'quake' | 'alert';
  source: string;
  title: string;
  severityLabel: string;
  place: string;
  time: string;
  link: string | null;
  scope: 'Utah' | 'National' | 'Global';
}

export interface TapeWire {
  title: string;
  source: string;
  publishedAt: string | null;
  link: string | null;
}

export interface TapeSpaceReading {
  radio: number | null;
  solar: number | null;
  geomagnetic: number | null;
  radioText: string | null;
  solarText: string | null;
  geomagneticText: string | null;
  forecastGeomagnetic: number | null;
  forecastText: string | null;
  forecastDate: string | null;
  kp: number | null;
  kpTime: string | null;
  alertCode: string | null;
  alertIssued: string | null;
  alertLine: string | null;
}

export interface TapeSituation {
  ground: TapeSlice<TapeHazard[]> & {
    failedSources: string[];
    counts: { quakes: number; utahAlerts: number; nationalSevere: number };
    /** Rows on the resilience feed that the house cut did not keep. */
    omitted: number;
  };
  space: {
    status: SourceStatus;
    source: string;
    asOf: string | null;
    reading: TapeSpaceReading;
  };
  wires: TapeSlice<TapeWire[]> & {
    overflow: number;
    failedSources: string[];
    /** Headlines on the wire that the house cut did not keep. */
    omitted: number;
  };
}

/** The line the person typed. Not a price and not a feed. */
export interface TapeYou {
  line: string;
}

/**
 * Present on pins written after the three-hand record.
 * attached is false: this pin carries no model reading.
 */
export interface TapeCaveHand {
  attached: false;
}

export const YOU_LINE_MAX = 240;

export interface TapePayload {
  version: 1;
  odds: TapeSlice<TapeMarket[]> & { shown: number };
  news: TapeSlice<TapeHeadline[]> & {
    overflow: number;
    failedSources: string[];
  };
  markets: TapeSlice<TapeQuote[]>;
  /** Absent on pins written before the situation freeze. */
  situation?: TapeSituation;
  /** Absent when the person did not type a line. */
  you?: TapeYou;
  /** Absent on pins written before the three-hand record. */
  cave?: TapeCaveHand;
}

export interface TapePin {
  id: string;
  userId: string;
  pinnedAt: string;
  payload: TapePayload;
}

export const CUT_CAP = 40;
export const SEAL_LINE_CAP = 100;

/** A proposed cut. The text is frozen. It is not a feed. */
export interface EvolutionCut {
  id: string;
  userId: string;
  sealId: string;
  title: string;
  body: string;
  createdAt: string;
}

/** A later row. It does not edit the cut. */
export interface EvolutionDecision {
  id: string;
  userId: string;
  cutId: string;
  decision: 'accept' | 'hold';
  createdAt: string;
}

/** A line typed in the sanctuary after that seal is accepted. Append-only. */
export interface SealLine {
  id: string;
  userId: string;
  body: string;
  createdAt: string;
}

export class LedgerError extends Error {
  constructor(
    message:
      | 'notes-full'
      | 'prints-full'
      | 'tape-full'
      | 'cuts-full'
      | 'lines-full'
      | 'cut-missing'
      | 'cut-decided'
      | 'user-not-found',
  ) {
    super(message);
    this.name = 'LedgerError';
  }
}

interface LedgerFile {
  notes: CaseNote[];
  prints: WalletPrint[];
  tape: TapePin[];
  cuts: EvolutionCut[];
  decisions: EvolutionDecision[];
  sealLines: SealLine[];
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
  return { notes: [], prints: [], tape: [], cuts: [], decisions: [], sealLines: [] };
}

async function readFileStore(): Promise<LedgerFile> {
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LedgerFile>;
    return {
      notes: Array.isArray(parsed.notes) ? parsed.notes : [],
      prints: Array.isArray(parsed.prints) ? parsed.prints : [],
      tape: Array.isArray(parsed.tape) ? parsed.tape : [],
      cuts: Array.isArray(parsed.cuts) ? parsed.cuts : [],
      decisions: Array.isArray(parsed.decisions) ? parsed.decisions : [],
      sealLines: Array.isArray(parsed.sealLines) ? parsed.sealLines : [],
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

CREATE TABLE IF NOT EXISTS cave_cuts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  seal_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT cave_cuts_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS cave_cuts_user_idx
  ON cave_cuts (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS cave_cut_decisions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  cut_id TEXT NOT NULL UNIQUE,
  decision TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT cave_cut_decisions_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE,
  CONSTRAINT cave_cut_decisions_cut_fk
    FOREIGN KEY (cut_id) REFERENCES cave_cuts (id) ON DELETE CASCADE,
  CONSTRAINT cave_cut_decisions_check CHECK (decision IN ('accept', 'hold'))
);

CREATE TABLE IF NOT EXISTS cave_seal_lines (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT cave_seal_lines_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS cave_seal_lines_user_idx
  ON cave_seal_lines (user_id, created_at DESC);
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function clip(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return text.length > max ? text.slice(0, max) : text;
}

function asSourceStatus(value: unknown): SourceStatus | null {
  if (
    value === 'LIVE' ||
    value === 'CACHED' ||
    value === 'STALE' ||
    value === 'OFFLINE' ||
    value === 'UNAVAILABLE'
  ) {
    return value;
  }
  return null;
}

function asStamp(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = clip(value, 40);
  if (!text || !Number.isFinite(Date.parse(text))) return null;
  return text;
}

function asCount(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) return null;
  return value;
}

function asNum(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value;
}

function asHttps(value: unknown): string | null {
  const text = clip(value, 400);
  if (!text || !text.startsWith('https://')) return null;
  return text;
}

function asNames(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  const names: string[] = [];
  for (const item of value) {
    const name = clip(item, 40);
    if (name) names.push(name);
    if (names.length >= max) break;
  }
  return names;
}

function asSliceHead(raw: unknown): { status: SourceStatus; source: string; asOf: string | null } | null {
  if (!isRecord(raw)) return null;
  const status = asSourceStatus(raw.status);
  const source = clip(raw.source, 160);
  if (!status || !source) return null;
  if (raw.asOf !== null && raw.asOf !== undefined && asStamp(raw.asOf) === null) return null;
  return { status, source, asOf: asStamp(raw.asOf) };
}

function asOdds(raw: unknown): TapePayload['odds'] | null {
  const head = asSliceHead(raw);
  if (!head || !isRecord(raw) || !Array.isArray(raw.rows)) return null;
  const rows: TapeMarket[] = [];
  for (const item of raw.rows) {
    if (!isRecord(item)) continue;
    const question = clip(item.question, 300);
    const outcome = clip(item.outcome, 80);
    const probabilityPct = asNum(item.probabilityPct);
    const volume24hUsd = asNum(item.volume24hUsd);
    if (!question || !outcome || probabilityPct === null || volume24hUsd === null) continue;
    if (probabilityPct < 0 || probabilityPct > 100 || volume24hUsd < 0) continue;
    rows.push({ question, outcome, probabilityPct, volume24hUsd });
    if (rows.length >= 12) break;
  }
  const shown = asCount(raw.shown, 100);
  return { ...head, shown: shown ?? rows.length, rows };
}

function asNews(raw: unknown): TapePayload['news'] | null {
  const head = asSliceHead(raw);
  if (!head || !isRecord(raw) || !Array.isArray(raw.rows)) return null;
  const overflow = asCount(raw.overflow, 100_000);
  if (overflow === null) return null;
  const rows: TapeHeadline[] = [];
  for (const item of raw.rows) {
    if (!isRecord(item)) continue;
    const title = clip(item.title, 300);
    const source = clip(item.source, 80);
    if (!title || !source) continue;
    if (item.publishedAt !== null && item.publishedAt !== undefined && asStamp(item.publishedAt) === null) {
      continue;
    }
    rows.push({ title, source, publishedAt: asStamp(item.publishedAt) });
    if (rows.length >= 24) break;
  }
  return { ...head, overflow, failedSources: asNames(raw.failedSources, 8), rows };
}

function asMarkets(raw: unknown): TapePayload['markets'] | null {
  const head = asSliceHead(raw);
  if (!head || !isRecord(raw) || !Array.isArray(raw.rows)) return null;
  const rows: TapeQuote[] = [];
  for (const item of raw.rows) {
    if (!isRecord(item)) continue;
    const pair = clip(item.pair, 40);
    const label = clip(item.label, 80);
    const priceUsd = asNum(item.priceUsd);
    if (!pair || !label || priceUsd === null || priceUsd < 0) continue;
    const change = item.change24hPct === null ? null : asNum(item.change24hPct);
    if (item.change24hPct !== null && change === null) continue;
    rows.push({ pair, label, priceUsd, change24hPct: change });
    if (rows.length >= 12) break;
  }
  return { ...head, rows };
}

function asGround(raw: unknown): TapeSituation['ground'] | null {
  const head = asSliceHead(raw);
  if (!head || !isRecord(raw) || !isRecord(raw.counts) || !Array.isArray(raw.rows)) return null;
  const quakes = asCount(raw.counts.quakes, 100_000);
  const utahAlerts = asCount(raw.counts.utahAlerts, 100_000);
  const nationalSevere = asCount(raw.counts.nationalSevere, 100_000);
  const omitted = asCount(raw.omitted, 100);
  if (quakes === null || utahAlerts === null || nationalSevere === null || omitted === null) return null;
  const rows: TapeHazard[] = [];
  for (const item of raw.rows) {
    if (!isRecord(item)) continue;
    const id = clip(item.id, 80);
    const title = clip(item.title, 300);
    const severityLabel = clip(item.severityLabel, 80);
    const place = clip(item.place, 180);
    const source = clip(item.source, 80);
    const time = asStamp(item.time);
    const kind = item.kind === 'quake' || item.kind === 'alert' ? item.kind : null;
    const scope = item.scope === 'Utah' || item.scope === 'National' || item.scope === 'Global' ? item.scope : null;
    if (!id || !title || !severityLabel || !place || !source || !time || !kind || !scope) continue;
    rows.push({
      id,
      kind,
      source,
      title,
      severityLabel,
      place,
      time,
      link: asHttps(item.link),
      scope,
    });
    if (rows.length >= 8) break;
  }
  return {
    ...head,
    failedSources: asNames(raw.failedSources, 8),
    counts: { quakes, utahAlerts, nationalSevere },
    omitted,
    rows,
  };
}

function asSpace(raw: unknown): TapeSituation['space'] | null {
  const head = asSliceHead(raw);
  if (!head || !isRecord(raw) || !isRecord(raw.reading)) return null;
  const reading = raw.reading;
  const numOrNull = (key: string): number | null | undefined => {
    const value = reading[key];
    if (value === null) return null;
    if (typeof value !== 'number') return undefined;
    return asNum(value);
  };
  const radio = numOrNull('radio');
  const solar = numOrNull('solar');
  const geomagnetic = numOrNull('geomagnetic');
  const forecastGeomagnetic = numOrNull('forecastGeomagnetic');
  const kp = numOrNull('kp');
  if (
    radio === undefined ||
    solar === undefined ||
    geomagnetic === undefined ||
    forecastGeomagnetic === undefined ||
    kp === undefined
  ) {
    return null;
  }
  return {
    ...head,
    reading: {
      radio,
      solar,
      geomagnetic,
      radioText: clip(reading.radioText, 40),
      solarText: clip(reading.solarText, 40),
      geomagneticText: clip(reading.geomagneticText, 40),
      forecastGeomagnetic,
      forecastText: clip(reading.forecastText, 40),
      forecastDate: clip(reading.forecastDate, 40),
      kp,
      kpTime: asStamp(reading.kpTime),
      alertCode: clip(reading.alertCode, 40),
      alertIssued: asStamp(reading.alertIssued),
      alertLine: clip(reading.alertLine, 160),
    },
  };
}

function asWires(raw: unknown): TapeSituation['wires'] | null {
  const head = asSliceHead(raw);
  if (!head || !isRecord(raw) || !Array.isArray(raw.rows)) return null;
  const overflow = asCount(raw.overflow, 100_000);
  const omitted = asCount(raw.omitted, 100);
  if (overflow === null || omitted === null) return null;
  const rows: TapeWire[] = [];
  for (const item of raw.rows) {
    if (!isRecord(item)) continue;
    const title = clip(item.title, 300);
    const source = clip(item.source, 80);
    if (!title || !source) continue;
    if (item.publishedAt !== null && item.publishedAt !== undefined && asStamp(item.publishedAt) === null) {
      continue;
    }
    rows.push({
      title,
      source,
      publishedAt: asStamp(item.publishedAt),
      link: asHttps(item.link),
    });
    if (rows.length >= 8) break;
  }
  return { ...head, overflow, omitted, failedSources: asNames(raw.failedSources, 8), rows };
}

function asSituation(raw: unknown): TapeSituation | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) return undefined;
  const ground = asGround(raw.ground);
  const space = asSpace(raw.space);
  const wires = asWires(raw.wires);
  if (!ground || !space || !wires) return undefined;
  return { ground, space, wires };
}

export function cleanYouLine(value: string): string | null {
  const line = value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!line || line.length > YOU_LINE_MAX) return null;
  return line;
}

function asYou(raw: unknown): TapeYou | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw) || typeof raw.line !== 'string') return undefined;
  const line = cleanYouLine(raw.line);
  if (!line) return undefined;
  return { line };
}

function asCave(raw: unknown): TapeCaveHand | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw) || raw.attached !== false) return undefined;
  if (Object.keys(raw).length !== 1) return undefined;
  return { attached: false };
}

/**
 * Read a stored pin. Version-1 pins that predate the situation freeze
 * still load. A source slice labeled MODEL is refused. Optional hands
 * that do not match the contract are omitted rather than rendered.
 * Returns null when the odds, news, or market hand itself is unreadable,
 * or when a situation object is present but not a real situation.
 */
export function readTapePayload(value: unknown): TapePayload | null {
  const raw = typeof value === 'string' ? safeParse(value) : value;
  if (!isRecord(raw) || raw.version !== 1) return null;
  const odds = asOdds(raw.odds);
  const news = asNews(raw.news);
  const markets = asMarkets(raw.markets);
  if (!odds || !news || !markets) return null;
  if (raw.situation !== undefined && asSituation(raw.situation) === undefined) return null;
  const situation = asSituation(raw.situation);
  const you = asYou(raw.you);
  const cave = asCave(raw.cave);
  const payload: TapePayload = { version: 1, odds, news, markets };
  if (situation) payload.situation = situation;
  if (you) payload.you = you;
  if (cave) payload.cave = cave;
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
  const payload = readTapePayload(row.payload);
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
    .flatMap((t) => {
      if (t.userId !== userId) return [];
      const payload = readTapePayload(t.payload);
      if (!payload) return [];
      return [{ ...t, payload }];
    })
    .sort((a, b) => b.pinnedAt.localeCompare(a.pinnedAt))
    .slice(0, cap);
}

export async function createTapePin(userId: string, payload: TapePayload): Promise<TapePin> {
  const clean = readTapePayload(payload);
  if (!clean?.situation || clean.cave?.attached !== false) {
    throw new Error('tape-payload');
  }
  const pin: TapePin = {
    id: randomUUID(),
    userId,
    pinnedAt: new Date().toISOString(),
    payload: clean,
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

function asCut(value: unknown): EvolutionCut | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as EvolutionCut;
  if (!row.id || !row.userId || !row.sealId || !row.title || !row.body || !row.createdAt) return null;
  if (!Number.isFinite(Date.parse(row.createdAt))) return null;
  return {
    id: row.id,
    userId: row.userId,
    sealId: row.sealId,
    title: row.title,
    body: row.body,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

function asDecision(value: unknown): EvolutionDecision | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as EvolutionDecision;
  if (row.decision !== 'accept' && row.decision !== 'hold') return null;
  if (!row.id || !row.userId || !row.cutId || !row.createdAt) return null;
  if (!Number.isFinite(Date.parse(row.createdAt))) return null;
  return {
    id: row.id,
    userId: row.userId,
    cutId: row.cutId,
    decision: row.decision,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

function asSealLine(value: unknown): SealLine | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as SealLine;
  if (!row.id || !row.userId || !row.body || !row.createdAt) return null;
  if (!Number.isFinite(Date.parse(row.createdAt))) return null;
  return {
    id: row.id,
    userId: row.userId,
    body: row.body,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

export async function listCuts(userId: string): Promise<EvolutionCut[]> {
  if (usePostgres()) {
    return withPg(async (client) => {
      const result = await client.query<{
        id: string;
        user_id: string;
        seal_id: string;
        title: string;
        body: string;
        created_at: Date | string;
      }>(
        `SELECT id, user_id, seal_id, title, body, created_at
           FROM cave_cuts WHERE user_id = $1
           ORDER BY created_at DESC`,
        [userId],
      );
      return result.rows.flatMap((row) => {
        const cut = asCut({
          id: row.id,
          userId: row.user_id,
          sealId: row.seal_id,
          title: row.title,
          body: row.body,
          createdAt: toIso(row.created_at),
        });
        return cut ? [cut] : [];
      });
    });
  }
  const data = await readFileStore();
  return data.cuts
    .flatMap((row) => {
      const cut = asCut(row);
      return cut && cut.userId === userId ? [cut] : [];
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listDecisions(userId: string): Promise<EvolutionDecision[]> {
  if (usePostgres()) {
    return withPg(async (client) => {
      const result = await client.query<{
        id: string;
        user_id: string;
        cut_id: string;
        decision: string;
        created_at: Date | string;
      }>(
        `SELECT id, user_id, cut_id, decision, created_at
           FROM cave_cut_decisions WHERE user_id = $1
           ORDER BY created_at DESC`,
        [userId],
      );
      return result.rows.flatMap((row) => {
        const decision = asDecision({
          id: row.id,
          userId: row.user_id,
          cutId: row.cut_id,
          decision: row.decision,
          createdAt: toIso(row.created_at),
        });
        return decision ? [decision] : [];
      });
    });
  }
  const data = await readFileStore();
  return data.decisions
    .flatMap((row) => {
      const decision = asDecision(row);
      return decision && decision.userId === userId ? [decision] : [];
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listSealLines(userId: string): Promise<SealLine[]> {
  if (usePostgres()) {
    return withPg(async (client) => {
      const result = await client.query<{
        id: string;
        user_id: string;
        body: string;
        created_at: Date | string;
      }>(
        `SELECT id, user_id, body, created_at
           FROM cave_seal_lines WHERE user_id = $1
           ORDER BY created_at DESC`,
        [userId],
      );
      return result.rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        body: row.body,
        createdAt: toIso(row.created_at),
      }));
    });
  }
  const data = await readFileStore();
  return data.sealLines
    .flatMap((row) => {
      const line = asSealLine(row);
      return line && line.userId === userId ? [line] : [];
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createCut(
  userId: string,
  input: { sealId: string; title: string; body: string },
): Promise<EvolutionCut> {
  const cut: EvolutionCut = {
    id: randomUUID(),
    userId,
    sealId: input.sealId,
    title: input.title,
    body: input.body,
    createdAt: new Date().toISOString(),
  };
  if (usePostgres()) {
    await withPg(async (client) => {
      const count = await client.query<{ n: string }>(
        'SELECT count(*)::text AS n FROM cave_cuts WHERE user_id = $1',
        [userId],
      );
      if (Number(count.rows[0]?.n ?? 0) >= CUT_CAP) throw new LedgerError('cuts-full');
      try {
        await client.query(
          `INSERT INTO cave_cuts (id, user_id, seal_id, title, body, created_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [cut.id, cut.userId, cut.sealId, cut.title, cut.body, cut.createdAt],
        );
      } catch (err) {
        if ((err as { code?: string }).code === '23503') throw new LedgerError('user-not-found');
        throw err;
      }
    });
    return cut;
  }
  return withLock(async () => {
    const data = await readFileStore();
    if (data.cuts.filter((row) => row.userId === userId).length >= CUT_CAP) {
      throw new LedgerError('cuts-full');
    }
    data.cuts.push(cut);
    await writeFileStore(data);
    return cut;
  });
}

export async function createDecision(
  userId: string,
  input: { cutId: string; decision: 'accept' | 'hold' },
): Promise<EvolutionDecision> {
  const row: EvolutionDecision = {
    id: randomUUID(),
    userId,
    cutId: input.cutId,
    decision: input.decision,
    createdAt: new Date().toISOString(),
  };
  if (usePostgres()) {
    await withPg(async (client) => {
      const owned = await client.query(
        'SELECT id FROM cave_cuts WHERE id = $1 AND user_id = $2',
        [input.cutId, userId],
      );
      if (owned.rowCount === 0) throw new LedgerError('cut-missing');
      try {
        await client.query(
          `INSERT INTO cave_cut_decisions (id, user_id, cut_id, decision, created_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [row.id, row.userId, row.cutId, row.decision, row.createdAt],
        );
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code === '23505') throw new LedgerError('cut-decided');
        if (code === '23503') throw new LedgerError('cut-missing');
        throw err;
      }
    });
    return row;
  }
  return withLock(async () => {
    const data = await readFileStore();
    const cut = data.cuts.find((item) => item.id === input.cutId && item.userId === userId);
    if (!cut) throw new LedgerError('cut-missing');
    if (data.decisions.some((item) => item.cutId === input.cutId)) {
      throw new LedgerError('cut-decided');
    }
    data.decisions.push(row);
    await writeFileStore(data);
    return row;
  });
}

export async function createSealLine(userId: string, body: string): Promise<SealLine> {
  const line: SealLine = {
    id: randomUUID(),
    userId,
    body,
    createdAt: new Date().toISOString(),
  };
  if (usePostgres()) {
    await withPg(async (client) => {
      const count = await client.query<{ n: string }>(
        'SELECT count(*)::text AS n FROM cave_seal_lines WHERE user_id = $1',
        [userId],
      );
      if (Number(count.rows[0]?.n ?? 0) >= SEAL_LINE_CAP) throw new LedgerError('lines-full');
      try {
        await client.query(
          `INSERT INTO cave_seal_lines (id, user_id, body, created_at)
           VALUES ($1, $2, $3, $4)`,
          [line.id, line.userId, line.body, line.createdAt],
        );
      } catch (err) {
        if ((err as { code?: string }).code === '23503') throw new LedgerError('user-not-found');
        throw err;
      }
    });
    return line;
  }
  return withLock(async () => {
    const data = await readFileStore();
    if (data.sealLines.filter((item) => item.userId === userId).length >= SEAL_LINE_CAP) {
      throw new LedgerError('lines-full');
    }
    data.sealLines.push(line);
    await writeFileStore(data);
    return line;
  });
}
