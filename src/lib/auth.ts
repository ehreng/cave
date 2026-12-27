import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { cookies, headers } from 'next/headers';

/**
 * Session + challenge cookies, RP config, and rate limiting.
 *
 * Tokens are HMAC-SHA256-signed JSON: base64url(payload) + '.' + base64url(mac).
 * Challenges are short-lived (5 min), bound to ceremony type and user, and
 * cleared on first verify attempt (single-use). Sessions last 7 days.
 */

/** ES256, EdDSA, RS256. Pinned explicitly: library defaults now also offer
 * experimental ML-DSA-44 (PQC), which we skip until support is boring. */
export const SUPPORTED_ALGORITHM_IDS = [-7, -8, -257];

export const SESSION_COOKIE = 'cave_session';
export const CHALLENGE_COOKIE = 'cave_challenge';
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const CHALLENGE_TTL_SECONDS = 5 * 60;

let cachedSecret: string | null = null;

async function getSecret(): Promise<string> {
  if (cachedSecret) return cachedSecret;
  const fromEnv = process.env.AUTH_SECRET?.trim();
  if (fromEnv) {
    if (fromEnv.length < 32) {
      throw new Error('AUTH_SECRET must be at least 32 characters.');
    }
    cachedSecret = fromEnv;
    return cachedSecret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'AUTH_SECRET is required in production. Set a long random value (openssl rand -base64 48).',
    );
  }
  // Local dev convenience: generate once and persist under .data/ (gitignored).
  const dir = path.join(process.cwd(), '.data');
  const file = path.join(dir, 'auth-secret');
  try {
    cachedSecret = (await fs.readFile(file, 'utf8')).trim();
    if (cachedSecret.length >= 32) return cachedSecret;
  } catch {
    // fall through to generate
  }
  cachedSecret = randomBytes(48).toString('base64url');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(file, cachedSecret, { mode: 0o600 });
  return cachedSecret;
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

async function sign(payload: Record<string, unknown>): Promise<string> {
  const body = b64url(JSON.stringify(payload));
  const mac = createHmac('sha256', await getSecret()).update(body).digest();
  return `${body}.${b64url(mac)}`;
}

async function verify<T extends { exp: number }>(token: string | undefined): Promise<T | null> {
  if (!token) return null;
  const [body, mac, ...rest] = token.split('.');
  if (!body || !mac || rest.length > 0) return null;
  const expected = createHmac('sha256', await getSecret()).update(body).digest();
  let given: Buffer;
  try {
    given = Buffer.from(mac, 'base64url');
  } catch {
    return null;
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  };
}

// ---------- Session ----------

export interface SessionPayload {
  userId: string;
  username: string;
  iat: number;
  exp: number;
  nonce: string;
}

export async function createSession(userId: string, username: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const token = await sign({
    userId,
    username,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
    nonce: randomBytes(16).toString('base64url'),
  } satisfies SessionPayload);
  (await cookies()).set(SESSION_COOKIE, token, cookieOptions(SESSION_TTL_SECONDS));
}

export async function getSession(): Promise<SessionPayload | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verify<SessionPayload>(token);
}

export async function destroySession(): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, '', cookieOptions(0));
}

// ---------- Challenge ----------

export interface ChallengePayload {
  challenge: string;
  type: 'register' | 'login';
  /** Set for registration (new or existing user) and username-based login. */
  userId?: string;
  username?: string;
  exp: number;
  nonce: string;
}

export async function setChallenge(
  payload: Omit<ChallengePayload, 'exp' | 'nonce'>,
): Promise<void> {
  const token = await sign({
    ...payload,
    exp: Math.floor(Date.now() / 1000) + CHALLENGE_TTL_SECONDS,
    nonce: randomBytes(16).toString('base64url'),
  } satisfies ChallengePayload);
  (await cookies()).set(CHALLENGE_COOKIE, token, cookieOptions(CHALLENGE_TTL_SECONDS));
}

/**
 * Read and immediately clear the challenge cookie. Clearing on every verify
 * attempt makes challenges single-use, including failed attempts.
 */
export async function consumeChallenge(
  expectedType: 'register' | 'login',
): Promise<ChallengePayload | null> {
  const store = await cookies();
  const token = store.get(CHALLENGE_COOKIE)?.value;
  store.set(CHALLENGE_COOKIE, '', cookieOptions(0));
  const payload = await verify<ChallengePayload>(token);
  if (!payload || payload.type !== expectedType) return null;
  return payload;
}

// ---------- Relying Party config ----------

/**
 * RP ID / origin from CAVE_RP_ID / CAVE_ORIGIN env, falling back to the
 * request Host header. Passkeys are bound to the RP ID domain: a credential
 * created on localhost will not work on your production domain and vice
 * versa. In production, set both env vars explicitly — the Host-header
 * fallback trusts the incoming request (fine behind a correctly configured
 * proxy, not a substitute for explicit config).
 */
export async function getRpConfig(): Promise<{ rpID: string; origin: string }> {
  const envRpId = process.env.CAVE_RP_ID?.trim();
  const envOrigin = process.env.CAVE_ORIGIN?.trim();
  if (envRpId && envOrigin) return { rpID: envRpId, origin: envOrigin };

  const h = await headers();
  const host = h.get('host') ?? 'localhost:3000';
  const hostname = host.split(':')[0];
  const proto =
    h.get('x-forwarded-proto') ??
    (hostname === 'localhost' || hostname === '127.0.0.1' ? 'http' : 'https');
  return {
    rpID: envRpId || hostname,
    origin: envOrigin || `${proto}://${host}`,
  };
}

/** Reject cross-origin POSTs to auth endpoints (defense in depth with SameSite=Lax). */
export async function checkOrigin(req: Request): Promise<boolean> {
  const origin = req.headers.get('origin');
  if (!origin) return true; // non-browser clients; cookies still required for state changes
  const { origin: expected } = await getRpConfig();
  return origin === expected;
}

// ---------- Rate limiting (in-memory, single-instance only) ----------

const buckets = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 5 * 60 * 1000;

export function rateLimit(req: Request, scope: string): boolean {
  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'local';
  const key = `${scope}:${ip}`;
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= RATE_LIMIT;
}

export function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

// ---------- Registration gate (open / invite / closed) ----------

export type RegistrationMode = 'open' | 'invite' | 'closed';

/**
 * Registration mode from CAVE_REGISTRATION_MODE. Defaults: `open` in
 * development (local testing), `invite` in production (a reachable
 * deployment must never default to open registration). An unrecognized
 * value fails closed by throwing — fix the env var.
 */
export function getRegistrationMode(): RegistrationMode {
  const raw = process.env.CAVE_REGISTRATION_MODE?.trim().toLowerCase();
  if (!raw) return process.env.NODE_ENV === 'production' ? 'invite' : 'open';
  if (raw === 'open' || raw === 'invite' || raw === 'closed') return raw;
  throw new Error(
    `Invalid CAVE_REGISTRATION_MODE "${raw}". Use open, invite, or closed.`,
  );
}

function constantTimeEqual(a: string, b: string): boolean {
  // Hash first so timingSafeEqual always compares equal-length buffers and
  // neither length nor prefix leaks through timing.
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

export interface RegistrationGateFailure {
  status: number;
  message: string;
}

/**
 * Gate check for creating a NEW account. Signed-in add-passkey flows must
 * bypass this (they already proved possession of a registered passkey).
 * Enforced on both register-options and register-verify.
 *
 * Returns null when registration may proceed, or a failure to send back.
 * In invite mode a missing CAVE_INVITE_CODE fails closed with a 500 —
 * misconfiguration must never silently become open registration.
 */
export function checkRegistrationGate(inviteCode: unknown): RegistrationGateFailure | null {
  const mode = getRegistrationMode();
  if (mode === 'open') return null;
  if (mode === 'closed') {
    return {
      status: 403,
      message: 'Registration is closed. Sign in with an existing passkey.',
    };
  }
  // invite mode
  const expected = process.env.CAVE_INVITE_CODE?.trim();
  if (!expected) {
    console.error(
      'CAVE_REGISTRATION_MODE=invite but CAVE_INVITE_CODE is not set. ' +
        'Registration is failing closed until it is configured.',
    );
    return {
      status: 500,
      message: 'Registration is not configured on this deployment. Contact the operator.',
    };
  }
  if (typeof inviteCode !== 'string' || !constantTimeEqual(inviteCode.trim(), expected)) {
    return {
      status: 403,
      message: 'A valid invite code is required to create an account.',
    };
  }
  return null;
}
