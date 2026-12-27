import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Pool, type PoolClient, type QueryResultRow } from 'pg';

/**
 * User/credential store with two backends behind one interface:
 *
 * - Postgres, when `DATABASE_URL` is set (production / Vercel + Neon).
 *   Schema: `db/schema.sql`; also created idempotently on first DB use so
 *   a fresh Neon database works without a manual migration step.
 * - File-based JSON under `.data/` when `DATABASE_URL` is unset — LOCAL,
 *   SINGLE-INSTANCE TESTING ONLY. It will not work correctly on serverless
 *   or multi-instance hosting (races, ephemeral filesystem).
 *
 * Both backends preserve the same semantics and error messages:
 * 'username-taken', 'credential-exists', 'user-not-found',
 * 'watchlist-duplicate'.
 *
 * Venture write layer (thesis / watchlist / positions / audit) lives here
 * too. Every venture query is scoped by userId — a row belonging to
 * another user is indistinguishable from a missing row.
 */

export interface CaveUser {
  id: string;
  username: string;
  displayName: string;
  createdAt: string;
}

export interface CaveCredential {
  /** base64url credential ID */
  id: string;
  userId: string;
  /** base64url COSE public key bytes */
  publicKey: string;
  counter: number;
  transports: string[];
  deviceType: string;
  backedUp: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

// ---------------------------------------------------------------------------
// Venture write-layer types (all plain serializable; safe as client props)
// ---------------------------------------------------------------------------

export interface CaveThesis {
  id: string;
  userId: string;
  title: string;
  body: string;
  /** 1 (low) .. 5 (high) */
  conviction: number;
  horizon: string;
  idempotencyKey?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ThesisInput {
  title: string;
  body: string;
  conviction: number;
  horizon: string;
}

export interface CaveWatchlistEntry {
  id: string;
  userId: string;
  symbol: string;
  label: string;
  note: string;
  idempotencyKey?: string | null;
  createdAt: string;
}

export interface WatchlistInput {
  symbol: string;
  label: string;
  note: string;
}

export interface CavePosition {
  id: string;
  userId: string;
  symbol: string;
  quantity: number;
  /** Per-unit cost as entered by the user. Never a live price. */
  costBasis: number;
  note: string;
  idempotencyKey?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PositionInput {
  symbol: string;
  quantity: number;
  costBasis: number;
  note: string;
}

export interface CaveAuditEntry {
  id: string;
  userId: string;
  action: string;
  entity: string;
  detail: string;
  /** Username of the actor (session), null on pre-metadata rows. */
  actor: string | null;
  /** Actor user id (contract field; equals userId for own writes). */
  actorId: string | null;
  /** Human summary of the write (mirrors detail). */
  summary: string | null;
  /** sha256 hex of the canonical write payload, null on old rows. */
  payloadHash: string | null;
  /** Client idempotency key, unique per user when present. */
  idempotencyKey: string | null;
  /** Coarse UA family only (e.g. "Chrome/macOS"), never a fingerprint. */
  deviceHint: string | null;
  /** Per-action correlation id (crypto.randomUUID at the action layer). */
  requestId: string | null;
  createdAt: string;
}

/** Audit metadata supplied by the action/route layer per write. */
export interface AuditMeta {
  actor?: string | null;
  actorId?: string | null;
  deviceHint?: string | null;
  requestId?: string | null;
  summary?: string | null;
  payloadHash?: string | null;
  idempotencyKey?: string | null;
}

export interface PortfolioSummary {
  positionCount: number;
  /** Sum of quantity * costBasis over all positions (cost, not value). */
  totalCostBasis: number;
}

/** Cost-basis summary only — no live valuation exists in this layer. */
export function summarizePositions(positions: CavePosition[]): PortfolioSummary {
  return {
    positionCount: positions.length,
    totalCostBasis: positions.reduce((sum, p) => sum + p.quantity * p.costBasis, 0),
  };
}

export function normalizeUsername(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const username = input.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(username)) return null;
  return username;
}

function usePostgres(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

// ---------------------------------------------------------------------------
// Postgres backend
// ---------------------------------------------------------------------------

/**
 * Keep in sync with db/schema.sql (the file is the human-readable source;
 * this copy lets a fresh database self-provision on first use).
 */
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS cave_users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  display_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT cave_users_username_unique UNIQUE (username)
);

CREATE TABLE IF NOT EXISTS cave_credentials (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  public_key TEXT NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0,
  transports TEXT[] NOT NULL DEFAULT '{}',
  device_type TEXT NOT NULL,
  backed_up BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL,
  last_used_at TIMESTAMPTZ,
  CONSTRAINT cave_credentials_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS cave_credentials_user_id_idx
  ON cave_credentials (user_id);

CREATE TABLE IF NOT EXISTS cave_thesis (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  conviction INT NOT NULL DEFAULT 3,
  horizon TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cave_thesis_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE,
  CONSTRAINT cave_thesis_conviction_range
    CHECK (conviction >= 1 AND conviction <= 5)
);

CREATE INDEX IF NOT EXISTS cave_thesis_user_id_idx
  ON cave_thesis (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS cave_watchlist (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cave_watchlist_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE,
  CONSTRAINT cave_watchlist_user_symbol_unique UNIQUE (user_id, symbol)
);

CREATE INDEX IF NOT EXISTS cave_watchlist_user_id_idx
  ON cave_watchlist (user_id, symbol);

CREATE TABLE IF NOT EXISTS cave_positions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  quantity NUMERIC NOT NULL DEFAULT 0,
  cost_basis NUMERIC NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cave_positions_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE,
  CONSTRAINT cave_positions_nonnegative
    CHECK (quantity >= 0 AND cost_basis >= 0)
);

CREATE INDEX IF NOT EXISTS cave_positions_user_id_idx
  ON cave_positions (user_id, symbol);

CREATE TABLE IF NOT EXISTS cave_audit (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  actor TEXT,
  actor_id TEXT,
  device_hint TEXT,
  request_id TEXT,
  summary TEXT,
  payload_hash TEXT,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cave_audit_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE
);

-- Audit metadata columns for databases created before they existed.
ALTER TABLE cave_audit ADD COLUMN IF NOT EXISTS actor TEXT;
ALTER TABLE cave_audit ADD COLUMN IF NOT EXISTS actor_id TEXT;
ALTER TABLE cave_audit ADD COLUMN IF NOT EXISTS device_hint TEXT;
ALTER TABLE cave_audit ADD COLUMN IF NOT EXISTS request_id TEXT;
ALTER TABLE cave_audit ADD COLUMN IF NOT EXISTS summary TEXT;
ALTER TABLE cave_audit ADD COLUMN IF NOT EXISTS payload_hash TEXT;
ALTER TABLE cave_audit ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
ALTER TABLE cave_thesis ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
ALTER TABLE cave_watchlist ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
ALTER TABLE cave_positions ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

-- Idempotency: one row per (user, key) on entities and audit alike.
CREATE UNIQUE INDEX IF NOT EXISTS cave_thesis_user_idem_idx
  ON cave_thesis (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS cave_watchlist_user_idem_idx
  ON cave_watchlist (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS cave_positions_user_idem_idx
  ON cave_positions (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS cave_audit_user_idem_idx
  ON cave_audit (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS cave_audit_user_id_idx
  ON cave_audit (user_id, created_at DESC);
`;

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  created_at: Date | string;
}

interface CredentialRow {
  id: string;
  user_id: string;
  public_key: string;
  counter: string | number;
  transports: string[] | null;
  device_type: string;
  backed_up: boolean;
  created_at: Date | string;
  last_used_at: Date | string | null;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapUser(row: UserRow): CaveUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    createdAt: toIso(row.created_at),
  };
}

function mapCredential(row: CredentialRow): CaveCredential {
  return {
    id: row.id,
    userId: row.user_id,
    publicKey: row.public_key,
    counter: Number(row.counter),
    transports: row.transports ?? [],
    deviceType: row.device_type,
    backedUp: row.backed_up,
    createdAt: toIso(row.created_at),
    lastUsedAt: row.last_used_at ? toIso(row.last_used_at) : null,
  };
}

interface ThesisRow {
  id: string;
  user_id: string;
  title: string;
  body: string;
  conviction: number;
  horizon: string;
  idempotency_key?: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface WatchlistRow {
  id: string;
  user_id: string;
  symbol: string;
  label: string;
  note: string;
  idempotency_key?: string | null;
  created_at: Date | string;
}

interface PositionRow {
  id: string;
  user_id: string;
  symbol: string;
  quantity: string | number;
  cost_basis: string | number;
  note: string;
  idempotency_key?: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface AuditRow {
  id: string;
  user_id: string;
  action: string;
  entity: string;
  detail: string;
  actor: string | null;
  actor_id: string | null;
  device_hint: string | null;
  request_id: string | null;
  summary: string | null;
  payload_hash: string | null;
  idempotency_key: string | null;
  created_at: Date | string;
}

function mapThesis(row: ThesisRow): CaveThesis {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    body: row.body,
    conviction: Number(row.conviction),
    horizon: row.horizon,
    idempotencyKey: row.idempotency_key ?? null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapWatchlistEntry(row: WatchlistRow): CaveWatchlistEntry {
  return {
    id: row.id,
    userId: row.user_id,
    symbol: row.symbol,
    label: row.label,
    note: row.note,
    idempotencyKey: row.idempotency_key ?? null,
    createdAt: toIso(row.created_at),
  };
}

function mapPosition(row: PositionRow): CavePosition {
  return {
    id: row.id,
    userId: row.user_id,
    symbol: row.symbol,
    quantity: Number(row.quantity),
    costBasis: Number(row.cost_basis),
    note: row.note,
    idempotencyKey: row.idempotency_key ?? null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapAuditEntry(row: AuditRow): CaveAuditEntry {
  return {
    id: row.id,
    userId: row.user_id,
    action: row.action,
    entity: row.entity,
    detail: row.detail,
    actor: row.actor ?? null,
    actorId: row.actor_id ?? null,
    deviceHint: row.device_hint ?? null,
    requestId: row.request_id ?? null,
    summary: row.summary ?? row.detail,
    payloadHash: row.payload_hash ?? null,
    idempotencyKey: row.idempotency_key ?? null,
    createdAt: toIso(row.created_at),
  };
}

const globalForPool = globalThis as typeof globalThis & {
  cavePgPool?: Pool;
  cavePgSchemaReady?: Promise<void>;
};

function sslConfig(connectionString: string): false | { rejectUnauthorized: boolean } {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    return false; // let pg surface the parse error on connect
  }
  const sslmode = url.searchParams.get('sslmode')?.toLowerCase();
  if (sslmode === 'disable') return false;
  if (sslmode === 'no-verify') return { rejectUnauthorized: false };
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
    // Local Postgres usually has no TLS; only use it if explicitly requested.
    return sslmode ? { rejectUnauthorized: true } : false;
  }
  // Remote hosts (Neon etc.): TLS with certificate verification. Neon
  // connection strings carry sslmode=require and a publicly valid cert.
  return { rejectUnauthorized: true };
}

function getPool(): Pool {
  if (!globalForPool.cavePgPool) {
    const connectionString = process.env.DATABASE_URL!.trim();
    globalForPool.cavePgPool = new Pool({
      connectionString,
      ssl: sslConfig(connectionString),
      // Serverless-friendly: each warm instance holds only a few sockets.
      // Use Neon's pooled connection string (the `-pooler` host) on Vercel.
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return globalForPool.cavePgPool;
}

async function ensureSchema(): Promise<void> {
  if (!globalForPool.cavePgSchemaReady) {
    globalForPool.cavePgSchemaReady = (async () => {
      const client = await getPool().connect();
      try {
        await client.query('BEGIN');
        // Serialize concurrent cold-start provisioning across instances.
        await client.query('SELECT pg_advisory_xact_lock($1)', [82083]);
        await client.query(SCHEMA_SQL);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    })().catch((err) => {
      // Allow a later request to retry instead of caching the failure.
      globalForPool.cavePgSchemaReady = undefined;
      throw err;
    });
  }
  return globalForPool.cavePgSchemaReady;
}

async function pgQuery<T extends QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  await ensureSchema();
  try {
    const result = await getPool().query(text, params as never[]);
    return result.rows as T[];
  } catch (err) {
    throw mapPgConflict(err) ?? err;
  }
}

interface PgError {
  code?: string;
  constraint?: string;
}

function mapPgConflict(err: unknown): Error | null {
  const pgErr = err as PgError;
  if (pgErr.code === '23505') {
    // unique_violation
    if (pgErr.constraint === 'cave_credentials_pkey') return new Error('credential-exists');
    if (pgErr.constraint === 'cave_watchlist_user_symbol_unique') {
      return new Error('watchlist-duplicate');
    }
    if (pgErr.constraint?.endsWith('_user_idem_idx')) {
      return new Error('idempotent-replay');
    }
    return new Error('username-taken');
  }
  if (pgErr.code === '23503') {
    // foreign_key_violation: row references a missing user
    return new Error('user-not-found');
  }
  return null;
}

async function pgTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  await ensureSchema();
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw mapPgConflict(err) ?? err;
  } finally {
    client.release();
  }
}

const pgStore = {
  async getUserByUsername(username: string): Promise<CaveUser | null> {
    const rows = await pgQuery<UserRow>(
      'SELECT id, username, display_name, created_at FROM cave_users WHERE username = $1',
      [username],
    );
    return rows[0] ? mapUser(rows[0]) : null;
  },

  async getUserById(id: string): Promise<CaveUser | null> {
    const rows = await pgQuery<UserRow>(
      'SELECT id, username, display_name, created_at FROM cave_users WHERE id = $1',
      [id],
    );
    return rows[0] ? mapUser(rows[0]) : null;
  },

  async getCredentialsForUser(userId: string): Promise<CaveCredential[]> {
    const rows = await pgQuery<CredentialRow>(
      `SELECT id, user_id, public_key, counter, transports, device_type,
              backed_up, created_at, last_used_at
         FROM cave_credentials WHERE user_id = $1 ORDER BY created_at`,
      [userId],
    );
    return rows.map(mapCredential);
  },

  async getCredentialById(id: string): Promise<CaveCredential | null> {
    const rows = await pgQuery<CredentialRow>(
      `SELECT id, user_id, public_key, counter, transports, device_type,
              backed_up, created_at, last_used_at
         FROM cave_credentials WHERE id = $1`,
      [id],
    );
    return rows[0] ? mapCredential(rows[0]) : null;
  },

  async createUserWithCredential(user: CaveUser, credential: CaveCredential): Promise<void> {
    await pgTransaction(async (client) => {
      await client.query(
        'INSERT INTO cave_users (id, username, display_name, created_at) VALUES ($1, $2, $3, $4)',
        [user.id, user.username, user.displayName, user.createdAt],
      );
      await client.query(
        `INSERT INTO cave_credentials
           (id, user_id, public_key, counter, transports, device_type, backed_up, created_at, last_used_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          credential.id,
          credential.userId,
          credential.publicKey,
          credential.counter,
          credential.transports,
          credential.deviceType,
          credential.backedUp,
          credential.createdAt,
          credential.lastUsedAt,
        ],
      );
    });
  },

  async addCredential(credential: CaveCredential): Promise<void> {
    await pgTransaction(async (client) => {
      const user = await client.query('SELECT id FROM cave_users WHERE id = $1', [
        credential.userId,
      ]);
      if (user.rowCount === 0) throw new Error('user-not-found');
      await client.query(
        `INSERT INTO cave_credentials
           (id, user_id, public_key, counter, transports, device_type, backed_up, created_at, last_used_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          credential.id,
          credential.userId,
          credential.publicKey,
          credential.counter,
          credential.transports,
          credential.deviceType,
          credential.backedUp,
          credential.createdAt,
          credential.lastUsedAt,
        ],
      );
    });
  },

  async updateCredentialAfterLogin(
    credentialId: string,
    newCounter: number,
    deviceType: string,
    backedUp: boolean,
  ): Promise<void> {
    await pgQuery(
      `UPDATE cave_credentials
          SET counter = $2, device_type = $3, backed_up = $4, last_used_at = $5
        WHERE id = $1`,
      [credentialId, newCounter, deviceType, backedUp, new Date().toISOString()],
    );
  },

  // --- Venture write layer (every query scoped by user_id) ---

  async listTheses(userId: string): Promise<CaveThesis[]> {
    const rows = await pgQuery<ThesisRow>(
      `SELECT id, user_id, title, body, conviction, horizon, created_at, updated_at
         FROM cave_thesis WHERE user_id = $1 ORDER BY updated_at DESC, created_at DESC`,
      [userId],
    );
    return rows.map(mapThesis);
  },

  async createThesis(
    userId: string,
    input: ThesisInput,
    idempotencyKey?: string | null,
  ): Promise<CaveThesis> {
    const now = new Date().toISOString();
    try {
      const rows = await pgQuery<ThesisRow>(
        `INSERT INTO cave_thesis
           (id, user_id, title, body, conviction, horizon, idempotency_key, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
         RETURNING id, user_id, title, body, conviction, horizon, idempotency_key, created_at, updated_at`,
        [randomUUID(), userId, input.title, input.body, input.conviction, input.horizon, idempotencyKey ?? null, now],
      );
      return mapThesis(rows[0]);
    } catch (err) {
      if (idempotencyKey && err instanceof Error && err.message === 'idempotent-replay') {
        const rows = await pgQuery<ThesisRow>(
          `SELECT id, user_id, title, body, conviction, horizon, idempotency_key, created_at, updated_at
             FROM cave_thesis WHERE user_id = $1 AND idempotency_key = $2`,
          [userId, idempotencyKey],
        );
        if (rows[0]) return mapThesis(rows[0]);
      }
      throw err;
    }
  },

  async updateThesis(
    userId: string,
    id: string,
    input: ThesisInput,
  ): Promise<CaveThesis | null> {
    const rows = await pgQuery<ThesisRow>(
      `UPDATE cave_thesis
          SET title = $3, body = $4, conviction = $5, horizon = $6, updated_at = $7
        WHERE id = $1 AND user_id = $2
       RETURNING id, user_id, title, body, conviction, horizon, created_at, updated_at`,
      [id, userId, input.title, input.body, input.conviction, input.horizon, new Date().toISOString()],
    );
    return rows[0] ? mapThesis(rows[0]) : null;
  },

  async deleteThesis(userId: string, id: string): Promise<boolean> {
    const rows = await pgQuery<{ id: string }>(
      'DELETE FROM cave_thesis WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, userId],
    );
    return rows.length > 0;
  },

  async listWatchlist(userId: string): Promise<CaveWatchlistEntry[]> {
    const rows = await pgQuery<WatchlistRow>(
      `SELECT id, user_id, symbol, label, note, created_at
         FROM cave_watchlist WHERE user_id = $1 ORDER BY symbol`,
      [userId],
    );
    return rows.map(mapWatchlistEntry);
  },

  async addWatchlistEntry(
    userId: string,
    input: WatchlistInput,
    idempotencyKey?: string | null,
  ): Promise<CaveWatchlistEntry> {
    try {
      const rows = await pgQuery<WatchlistRow>(
        `INSERT INTO cave_watchlist (id, user_id, symbol, label, note, idempotency_key, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, user_id, symbol, label, note, idempotency_key, created_at`,
        [randomUUID(), userId, input.symbol, input.label, input.note, idempotencyKey ?? null, new Date().toISOString()],
      );
      return mapWatchlistEntry(rows[0]);
    } catch (err) {
      if (idempotencyKey && err instanceof Error && err.message === 'idempotent-replay') {
        const rows = await pgQuery<WatchlistRow>(
          `SELECT id, user_id, symbol, label, note, idempotency_key, created_at
             FROM cave_watchlist WHERE user_id = $1 AND idempotency_key = $2`,
          [userId, idempotencyKey],
        );
        if (rows[0]) return mapWatchlistEntry(rows[0]);
      }
      throw err;
    }
  },

  async removeWatchlistEntry(userId: string, id: string): Promise<boolean> {
    const rows = await pgQuery<{ id: string }>(
      'DELETE FROM cave_watchlist WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, userId],
    );
    return rows.length > 0;
  },

  async listPositions(userId: string): Promise<CavePosition[]> {
    const rows = await pgQuery<PositionRow>(
      `SELECT id, user_id, symbol, quantity, cost_basis, note, created_at, updated_at
         FROM cave_positions WHERE user_id = $1 ORDER BY symbol, created_at`,
      [userId],
    );
    return rows.map(mapPosition);
  },

  async createPosition(
    userId: string,
    input: PositionInput,
    idempotencyKey?: string | null,
  ): Promise<CavePosition> {
    const now = new Date().toISOString();
    try {
      const rows = await pgQuery<PositionRow>(
        `INSERT INTO cave_positions
           (id, user_id, symbol, quantity, cost_basis, note, idempotency_key, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
         RETURNING id, user_id, symbol, quantity, cost_basis, note, idempotency_key, created_at, updated_at`,
        [randomUUID(), userId, input.symbol, input.quantity, input.costBasis, input.note, idempotencyKey ?? null, now],
      );
      return mapPosition(rows[0]);
    } catch (err) {
      if (idempotencyKey && err instanceof Error && err.message === 'idempotent-replay') {
        const rows = await pgQuery<PositionRow>(
          `SELECT id, user_id, symbol, quantity, cost_basis, note, idempotency_key, created_at, updated_at
             FROM cave_positions WHERE user_id = $1 AND idempotency_key = $2`,
          [userId, idempotencyKey],
        );
        if (rows[0]) return mapPosition(rows[0]);
      }
      throw err;
    }
  },

  async updatePosition(
    userId: string,
    id: string,
    input: PositionInput,
  ): Promise<CavePosition | null> {
    const rows = await pgQuery<PositionRow>(
      `UPDATE cave_positions
          SET symbol = $3, quantity = $4, cost_basis = $5, note = $6, updated_at = $7
        WHERE id = $1 AND user_id = $2
       RETURNING id, user_id, symbol, quantity, cost_basis, note, created_at, updated_at`,
      [id, userId, input.symbol, input.quantity, input.costBasis, input.note, new Date().toISOString()],
    );
    return rows[0] ? mapPosition(rows[0]) : null;
  },

  async deletePosition(userId: string, id: string): Promise<boolean> {
    const rows = await pgQuery<{ id: string }>(
      'DELETE FROM cave_positions WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, userId],
    );
    return rows.length > 0;
  },

  async addAuditEntry(
    userId: string,
    action: string,
    entity: string,
    detail: string,
    meta?: AuditMeta,
  ): Promise<CaveAuditEntry> {
    // created_at defaults to DB now() (microsecond resolution) so
    // same-millisecond audit writes still order correctly.
    try {
      const rows = await pgQuery<AuditRow>(
        `INSERT INTO cave_audit
           (id, user_id, action, entity, detail, actor, actor_id, device_hint,
            request_id, summary, payload_hash, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING id, user_id, action, entity, detail, actor, actor_id,
                   device_hint, request_id, summary, payload_hash,
                   idempotency_key, created_at`,
        [
          randomUUID(), userId, action, entity, detail,
          meta?.actor ?? null, meta?.actorId ?? userId,
          meta?.deviceHint ?? null, meta?.requestId ?? null,
          meta?.summary ?? detail, meta?.payloadHash ?? null,
          meta?.idempotencyKey ?? null,
        ],
      );
      return mapAuditEntry(rows[0]);
    } catch (err) {
      // Replay of the same idempotency key returns the prior audit row.
      if (meta?.idempotencyKey && err instanceof Error && err.message === 'idempotent-replay') {
        const prior = await pgStore.findAuditByIdempotencyKey(userId, meta.idempotencyKey);
        if (prior) return prior;
      }
      throw err;
    }
  },

  async listAudit(userId: string, limit: number): Promise<CaveAuditEntry[]> {
    const rows = await pgQuery<AuditRow>(
      `SELECT id, user_id, action, entity, detail, actor, actor_id,
              device_hint, request_id, summary, payload_hash,
              idempotency_key, created_at
         FROM cave_audit WHERE user_id = $1
        ORDER BY created_at DESC LIMIT $2`,
      [userId, limit],
    );
    return rows.map(mapAuditEntry);
  },

  async findAuditByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<CaveAuditEntry | null> {
    const rows = await pgQuery<AuditRow>(
      `SELECT id, user_id, action, entity, detail, actor, actor_id,
              device_hint, request_id, summary, payload_hash,
              idempotency_key, created_at
         FROM cave_audit WHERE user_id = $1 AND idempotency_key = $2 LIMIT 1`,
      [userId, idempotencyKey],
    );
    return rows[0] ? mapAuditEntry(rows[0]) : null;
  },
};

// ---------------------------------------------------------------------------
// File backend (local testing only, DATABASE_URL unset)
// ---------------------------------------------------------------------------

/** Fill contract fields on pre-metadata audit rows (old .data files). */
function normalizeAuditEntry(entry: CaveAuditEntry): CaveAuditEntry {
  return {
    ...entry,
    actor: entry.actor ?? null,
    actorId: entry.actorId ?? entry.userId,
    deviceHint: entry.deviceHint ?? null,
    requestId: entry.requestId ?? null,
    summary: entry.summary ?? entry.detail,
    payloadHash: entry.payloadHash ?? null,
    idempotencyKey: entry.idempotencyKey ?? null,
  };
}

interface StoreData {
  users: CaveUser[];
  credentials: CaveCredential[];
  theses: CaveThesis[];
  watchlist: CaveWatchlistEntry[];
  positions: CavePosition[];
  audit: CaveAuditEntry[];
}

const DATA_DIR = path.join(process.cwd(), '.data');
const DATA_FILE = path.join(DATA_DIR, 'cave.json');

// Serialize all read-modify-write cycles within this process.
let queue: Promise<unknown> = Promise.resolve();
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

async function readData(): Promise<StoreData> {
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    // Backward compatible: files written before the venture layer simply
    // lack the newer keys and default to empty.
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      credentials: Array.isArray(parsed.credentials) ? parsed.credentials : [],
      theses: Array.isArray(parsed.theses) ? parsed.theses : [],
      watchlist: Array.isArray(parsed.watchlist) ? parsed.watchlist : [],
      positions: Array.isArray(parsed.positions) ? parsed.positions : [],
      audit: Array.isArray(parsed.audit) ? parsed.audit : [],
    };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { users: [], credentials: [], theses: [], watchlist: [], positions: [], audit: [] };
    }
    throw err;
  }
}

async function writeData(data: StoreData): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = path.join(DATA_DIR, `.cave.${process.pid}.${randomUUID()}.tmp`);
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  await fs.rename(tmp, DATA_FILE); // atomic on same filesystem
}

const fileStore = {
  async getUserByUsername(username: string): Promise<CaveUser | null> {
    const data = await readData();
    return data.users.find((u) => u.username === username) ?? null;
  },

  async getUserById(id: string): Promise<CaveUser | null> {
    const data = await readData();
    return data.users.find((u) => u.id === id) ?? null;
  },

  async getCredentialsForUser(userId: string): Promise<CaveCredential[]> {
    const data = await readData();
    return data.credentials.filter((c) => c.userId === userId);
  },

  async getCredentialById(id: string): Promise<CaveCredential | null> {
    const data = await readData();
    return data.credentials.find((c) => c.id === id) ?? null;
  },

  async createUserWithCredential(user: CaveUser, credential: CaveCredential): Promise<void> {
    await withLock(async () => {
      const data = await readData();
      if (data.users.some((u) => u.username === user.username || u.id === user.id)) {
        throw new Error('username-taken');
      }
      if (data.credentials.some((c) => c.id === credential.id)) {
        throw new Error('credential-exists');
      }
      data.users.push(user);
      data.credentials.push(credential);
      await writeData(data);
    });
  },

  async addCredential(credential: CaveCredential): Promise<void> {
    await withLock(async () => {
      const data = await readData();
      if (!data.users.some((u) => u.id === credential.userId)) {
        throw new Error('user-not-found');
      }
      if (data.credentials.some((c) => c.id === credential.id)) {
        throw new Error('credential-exists');
      }
      data.credentials.push(credential);
      await writeData(data);
    });
  },

  async updateCredentialAfterLogin(
    credentialId: string,
    newCounter: number,
    deviceType: string,
    backedUp: boolean,
  ): Promise<void> {
    await withLock(async () => {
      const data = await readData();
      const cred = data.credentials.find((c) => c.id === credentialId);
      if (!cred) return;
      cred.counter = newCounter;
      cred.deviceType = deviceType;
      cred.backedUp = backedUp;
      cred.lastUsedAt = new Date().toISOString();
      await writeData(data);
    });
  },

  // --- Venture write layer (every access scoped by userId) ---

  async listTheses(userId: string): Promise<CaveThesis[]> {
    const data = await readData();
    return data.theses
      .filter((t) => t.userId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.createdAt.localeCompare(a.createdAt));
  },

  async createThesis(
    userId: string,
    input: ThesisInput,
    idempotencyKey?: string | null,
  ): Promise<CaveThesis> {
    return withLock(async () => {
      const data = await readData();
      if (!data.users.some((u) => u.id === userId)) throw new Error('user-not-found');
      if (idempotencyKey) {
        const prior = data.theses.find(
          (t) => t.userId === userId && t.idempotencyKey === idempotencyKey,
        );
        if (prior) return prior;
      }
      const now = new Date().toISOString();
      const thesis: CaveThesis = {
        id: randomUUID(),
        userId,
        title: input.title,
        body: input.body,
        conviction: input.conviction,
        horizon: input.horizon,
        idempotencyKey: idempotencyKey ?? null,
        createdAt: now,
        updatedAt: now,
      };
      data.theses.push(thesis);
      await writeData(data);
      return thesis;
    });
  },

  async updateThesis(
    userId: string,
    id: string,
    input: ThesisInput,
  ): Promise<CaveThesis | null> {
    return withLock(async () => {
      const data = await readData();
      const thesis = data.theses.find((t) => t.id === id && t.userId === userId);
      if (!thesis) return null;
      thesis.title = input.title;
      thesis.body = input.body;
      thesis.conviction = input.conviction;
      thesis.horizon = input.horizon;
      thesis.updatedAt = new Date().toISOString();
      await writeData(data);
      return thesis;
    });
  },

  async deleteThesis(userId: string, id: string): Promise<boolean> {
    return withLock(async () => {
      const data = await readData();
      const before = data.theses.length;
      data.theses = data.theses.filter((t) => !(t.id === id && t.userId === userId));
      if (data.theses.length === before) return false;
      await writeData(data);
      return true;
    });
  },

  async listWatchlist(userId: string): Promise<CaveWatchlistEntry[]> {
    const data = await readData();
    return data.watchlist
      .filter((w) => w.userId === userId)
      .sort((a, b) => a.symbol.localeCompare(b.symbol));
  },

  async addWatchlistEntry(
    userId: string,
    input: WatchlistInput,
    idempotencyKey?: string | null,
  ): Promise<CaveWatchlistEntry> {
    return withLock(async () => {
      const data = await readData();
      if (!data.users.some((u) => u.id === userId)) throw new Error('user-not-found');
      if (idempotencyKey) {
        const prior = data.watchlist.find(
          (w) => w.userId === userId && w.idempotencyKey === idempotencyKey,
        );
        if (prior) return prior;
      }
      if (data.watchlist.some((w) => w.userId === userId && w.symbol === input.symbol)) {
        throw new Error('watchlist-duplicate');
      }
      const entry: CaveWatchlistEntry = {
        id: randomUUID(),
        userId,
        symbol: input.symbol,
        label: input.label,
        note: input.note,
        idempotencyKey: idempotencyKey ?? null,
        createdAt: new Date().toISOString(),
      };
      data.watchlist.push(entry);
      await writeData(data);
      return entry;
    });
  },

  async removeWatchlistEntry(userId: string, id: string): Promise<boolean> {
    return withLock(async () => {
      const data = await readData();
      const before = data.watchlist.length;
      data.watchlist = data.watchlist.filter((w) => !(w.id === id && w.userId === userId));
      if (data.watchlist.length === before) return false;
      await writeData(data);
      return true;
    });
  },

  async listPositions(userId: string): Promise<CavePosition[]> {
    const data = await readData();
    return data.positions
      .filter((p) => p.userId === userId)
      .sort((a, b) => a.symbol.localeCompare(b.symbol) || a.createdAt.localeCompare(b.createdAt));
  },

  async createPosition(
    userId: string,
    input: PositionInput,
    idempotencyKey?: string | null,
  ): Promise<CavePosition> {
    return withLock(async () => {
      const data = await readData();
      if (!data.users.some((u) => u.id === userId)) throw new Error('user-not-found');
      if (idempotencyKey) {
        const prior = data.positions.find(
          (pos) => pos.userId === userId && pos.idempotencyKey === idempotencyKey,
        );
        if (prior) return prior;
      }
      const now = new Date().toISOString();
      const position: CavePosition = {
        id: randomUUID(),
        userId,
        symbol: input.symbol,
        quantity: input.quantity,
        costBasis: input.costBasis,
        note: input.note,
        idempotencyKey: idempotencyKey ?? null,
        createdAt: now,
        updatedAt: now,
      };
      data.positions.push(position);
      await writeData(data);
      return position;
    });
  },

  async updatePosition(
    userId: string,
    id: string,
    input: PositionInput,
  ): Promise<CavePosition | null> {
    return withLock(async () => {
      const data = await readData();
      const position = data.positions.find((p) => p.id === id && p.userId === userId);
      if (!position) return null;
      position.symbol = input.symbol;
      position.quantity = input.quantity;
      position.costBasis = input.costBasis;
      position.note = input.note;
      position.updatedAt = new Date().toISOString();
      await writeData(data);
      return position;
    });
  },

  async deletePosition(userId: string, id: string): Promise<boolean> {
    return withLock(async () => {
      const data = await readData();
      const before = data.positions.length;
      data.positions = data.positions.filter((p) => !(p.id === id && p.userId === userId));
      if (data.positions.length === before) return false;
      await writeData(data);
      return true;
    });
  },

  async addAuditEntry(
    userId: string,
    action: string,
    entity: string,
    detail: string,
    meta?: AuditMeta,
  ): Promise<CaveAuditEntry> {
    return withLock(async () => {
      const data = await readData();
      if (!data.users.some((u) => u.id === userId)) throw new Error('user-not-found');
      if (meta?.idempotencyKey) {
        const prior = data.audit.find(
          (a) => a.userId === userId && a.idempotencyKey === meta.idempotencyKey,
        );
        if (prior) return normalizeAuditEntry(prior);
      }
      const entry: CaveAuditEntry = {
        id: randomUUID(),
        userId,
        action,
        entity,
        detail,
        actor: meta?.actor ?? null,
        actorId: meta?.actorId ?? userId,
        deviceHint: meta?.deviceHint ?? null,
        requestId: meta?.requestId ?? null,
        summary: meta?.summary ?? detail,
        payloadHash: meta?.payloadHash ?? null,
        idempotencyKey: meta?.idempotencyKey ?? null,
        createdAt: new Date().toISOString(),
      };
      data.audit.push(entry);
      await writeData(data);
      return entry;
    });
  },

  async listAudit(userId: string, limit: number): Promise<CaveAuditEntry[]> {
    const data = await readData();
    // Insertion index breaks same-millisecond ties so newest stays first.
    return data.audit
      .map((entry, index) => ({ entry, index }))
      .filter(({ entry }) => entry.userId === userId)
      .sort(
        (a, b) =>
          b.entry.createdAt.localeCompare(a.entry.createdAt) || b.index - a.index,
      )
      .map(({ entry }) => normalizeAuditEntry(entry))
      .slice(0, limit);
  },

  async findAuditByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<CaveAuditEntry | null> {
    const data = await readData();
    const prior = data.audit.find(
      (a) => a.userId === userId && a.idempotencyKey === idempotencyKey,
    );
    return prior ? normalizeAuditEntry(prior) : null;
  },
};

// ---------------------------------------------------------------------------
// Public interface (dispatches on DATABASE_URL)
// ---------------------------------------------------------------------------

function store() {
  return usePostgres() ? pgStore : fileStore;
}

export async function getUserByUsername(username: string): Promise<CaveUser | null> {
  return store().getUserByUsername(username);
}

export async function getUserById(id: string): Promise<CaveUser | null> {
  return store().getUserById(id);
}

export async function getCredentialsForUser(userId: string): Promise<CaveCredential[]> {
  return store().getCredentialsForUser(userId);
}

export async function getCredentialById(id: string): Promise<CaveCredential | null> {
  return store().getCredentialById(id);
}

/**
 * Create a brand-new user together with their first credential.
 * Throws 'username-taken' or 'credential-exists' on conflicts.
 */
export async function createUserWithCredential(
  user: CaveUser,
  credential: CaveCredential,
): Promise<void> {
  return store().createUserWithCredential(user, credential);
}

/** Add another credential to an existing user. Throws 'credential-exists'. */
export async function addCredential(credential: CaveCredential): Promise<void> {
  return store().addCredential(credential);
}

export async function updateCredentialAfterLogin(
  credentialId: string,
  newCounter: number,
  deviceType: string,
  backedUp: boolean,
): Promise<void> {
  return store().updateCredentialAfterLogin(credentialId, newCounter, deviceType, backedUp);
}

// ---------------------------------------------------------------------------
// Venture write layer (public; every function scoped by userId)
// ---------------------------------------------------------------------------

/** Theses for one user, most recently updated first. */
export async function listTheses(userId: string): Promise<CaveThesis[]> {
  return store().listTheses(userId);
}

/** Throws 'user-not-found' if userId has no user row. */
export async function createThesis(
  userId: string,
  input: ThesisInput,
  idempotencyKey?: string | null,
): Promise<CaveThesis> {
  return store().createThesis(userId, input, idempotencyKey);
}

/** Null when the thesis does not exist or belongs to another user. */
export async function updateThesis(
  userId: string,
  id: string,
  input: ThesisInput,
): Promise<CaveThesis | null> {
  return store().updateThesis(userId, id, input);
}

/** False when the thesis does not exist or belongs to another user. */
export async function deleteThesis(userId: string, id: string): Promise<boolean> {
  return store().deleteThesis(userId, id);
}

/** Watchlist for one user, ordered by symbol. */
export async function listWatchlist(userId: string): Promise<CaveWatchlistEntry[]> {
  return store().listWatchlist(userId);
}

/**
 * Throws 'watchlist-duplicate' when the symbol is already on this user's
 * watchlist, 'user-not-found' if userId has no user row.
 */
export async function addWatchlistEntry(
  userId: string,
  input: WatchlistInput,
  idempotencyKey?: string | null,
): Promise<CaveWatchlistEntry> {
  return store().addWatchlistEntry(userId, input, idempotencyKey);
}

/** False when the entry does not exist or belongs to another user. */
export async function removeWatchlistEntry(userId: string, id: string): Promise<boolean> {
  return store().removeWatchlistEntry(userId, id);
}

/** Positions for one user, ordered by symbol. */
export async function listPositions(userId: string): Promise<CavePosition[]> {
  return store().listPositions(userId);
}

/** Throws 'user-not-found' if userId has no user row. */
export async function createPosition(
  userId: string,
  input: PositionInput,
  idempotencyKey?: string | null,
): Promise<CavePosition> {
  return store().createPosition(userId, input, idempotencyKey);
}

/** Null when the position does not exist or belongs to another user. */
export async function updatePosition(
  userId: string,
  id: string,
  input: PositionInput,
): Promise<CavePosition | null> {
  return store().updatePosition(userId, id, input);
}

/** False when the position does not exist or belongs to another user. */
export async function deletePosition(userId: string, id: string): Promise<boolean> {
  return store().deletePosition(userId, id);
}

/** Append one audit row. Throws 'user-not-found' if userId has no user row. */
export async function addAuditEntry(
  userId: string,
  action: string,
  entity: string,
  detail: string,
  meta?: AuditMeta,
): Promise<CaveAuditEntry> {
  return store().addAuditEntry(userId, action, entity, detail, meta);
}

/** Most recent audit entries for one user (limit clamped to 1..1000). */
export async function findAuditByIdempotencyKey(
  userId: string,
  idempotencyKey: string,
): Promise<CaveAuditEntry | null> {
  return store().findAuditByIdempotencyKey(userId, idempotencyKey);
}

export async function listAudit(userId: string, limit = 100): Promise<CaveAuditEntry[]> {
  const clamped = Math.min(1000, Math.max(1, Math.floor(limit) || 100));
  return store().listAudit(userId, clamped);
}
