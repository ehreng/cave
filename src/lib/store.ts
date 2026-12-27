import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

/**
 * File-based user/credential store for LOCAL, SINGLE-INSTANCE TESTING ONLY.
 *
 * Data lives in `.data/cave.json` (gitignored). This is not suitable for
 * serverless or multi-instance production: concurrent instances would race
 * and the filesystem may be ephemeral. Replace with Postgres (users +
 * credentials tables, unique indexes on username and credential id) before
 * any real deployment. See README "Known limits".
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

export function normalizeUsername(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const username = input.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(username)) return null;
  return username;
}

export async function getUserByUsername(username: string): Promise<CaveUser | null> {
  const data = await readData();
  return data.users.find((u) => u.username === username) ?? null;
}

export async function getUserById(id: string): Promise<CaveUser | null> {
  const data = await readData();
  return data.users.find((u) => u.id === id) ?? null;
}

export async function getCredentialsForUser(userId: string): Promise<CaveCredential[]> {
  const data = await readData();
  return data.credentials.filter((c) => c.userId === userId);
}

export async function getCredentialById(id: string): Promise<CaveCredential | null> {
  const data = await readData();
  return data.credentials.find((c) => c.id === id) ?? null;
}

/**
 * Create a brand-new user together with their first credential.
 * Throws 'username-taken' or 'credential-exists' on conflicts.
 */
export async function createUserWithCredential(
  user: CaveUser,
  credential: CaveCredential,
): Promise<void> {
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
}

/** Add another credential to an existing user. Throws 'credential-exists'. */
export async function addCredential(credential: CaveCredential): Promise<void> {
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
}

export async function updateCredentialAfterLogin(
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
}
