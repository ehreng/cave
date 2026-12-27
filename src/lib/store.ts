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
 * 'username-taken', 'credential-exists', 'user-not-found'.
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
  const result = await getPool().query(text, params as never[]);
  return result.rows as T[];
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
    return new Error('username-taken');
  }
  if (pgErr.code === '23503') {
    // foreign_key_violation: credential references a missing user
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
};

// ---------------------------------------------------------------------------
// File backend (local testing only, DATABASE_URL unset)
// ---------------------------------------------------------------------------

interface StoreData {
  users: CaveUser[];
  credentials: CaveCredential[];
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
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      credentials: Array.isArray(parsed.credentials) ? parsed.credentials : [],
    };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { users: [], credentials: [] };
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
