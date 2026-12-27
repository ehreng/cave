'use server';

import { createHash, randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { getSession } from '@/lib/auth';
import * as store from '@/lib/store';
import type {
  AuditMeta,
  PositionInput,
  ThesisInput,
  WatchlistInput,
} from '@/lib/store';

/**
 * Venture write actions. Every action verifies the session itself
 * (middleware is never the boundary), validates input, writes scoped to
 * the session user, appends an audit entry, and revalidates the
 * dashboard surfaces. Validation/auth failures return { error } —
 * these actions do not throw for bad input.
 */

export type ActionResult = { ok: true } | { error: string };

const SYMBOL_RE = /^[A-Z0-9.\-/]{1,12}$/;
const MAX_QUANTITY = 1e12;
const MAX_COST_BASIS = 1e12;

function fail(error: string): ActionResult {
  return { error };
}

/** Per-user write rate limit: 60 actions / minute / instance (AGENTS rule 3). */
const writeHits = new Map<string, number[]>();
function rateLimited(userId: string): boolean {
  const now = Date.now();
  const hits = (writeHits.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (hits.length >= 60) return true;
  hits.push(now);
  writeHits.set(userId, hits);
  return false;
}

interface Actor {
  userId: string;
  meta: AuditMeta;
}

/**
 * Coarse device hint from the User-Agent: browser family / OS family
 * only (e.g. "Chrome/macOS"), truncated. Deliberately not a fingerprint
 * — no versions, no model numbers, nothing beyond family.
 */
function deviceHintFromUa(ua: string | null): string | null {
  if (!ua) return null;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\/|Chromium\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'Other';
  const os = /iPhone|iPad|iPod/.test(ua)
    ? 'iOS'
    : /Android/.test(ua)
      ? 'Android'
      : /Mac OS X|Macintosh/.test(ua)
        ? 'macOS'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Other';
  return `${browser}/${os}`.slice(0, 64);
}

async function requireActor(): Promise<Actor | null> {
  const session = await getSession();
  if (!session) return null;
  if (rateLimited(session.userId)) return null;
  const h = await headers().catch(() => null);
  return {
    userId: session.userId,
    meta: {
      actor: session.username,
      actorId: session.userId,
      deviceHint: deviceHintFromUa(h?.get('user-agent') ?? null),
      requestId: randomUUID(),
    },
  };
}

/** Canonical JSON (sorted keys) so payloadHash is stable per payload. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
    .join(',')}}`;
}

function payloadHash(payload: unknown): string {
  return createHash('sha256').update(canonicalJson(payload)).digest('hex');
}

async function audit(
  actor: Actor,
  action: string,
  entity: string,
  detail: string,
  payload?: unknown,
  idempotencyKey?: string | null,
): Promise<void> {
  await store.addAuditEntry(actor.userId, action, entity, detail, {
    ...actor.meta,
    summary: detail,
    payloadHash: payloadHash(payload ?? { action, entity, detail }),
    idempotencyKey: idempotencyKey ?? null,
  });
}

/**
 * Persisted replay check: if this idempotency key already produced an
 * audit row for this user, the write already happened — return the
 * prior result (ok) without duplicating entity or audit rows. Survives
 * restarts/instances via the unique (user_id, idempotency_key) indexes.
 */
async function alreadyApplied(
  actor: Actor,
  key: string | undefined,
): Promise<boolean> {
  const clean = cleanIdempotencyKey(key);
  if (!clean) return false;
  const prior = await store.findAuditByIdempotencyKey(actor.userId, clean);
  return prior !== null;
}

/**
 * Idempotency for create actions. A client-supplied key (form/palette)
 * makes a double-submit or retry return the first result instead of
 * writing twice. Keys are scoped per user+action, held in memory for
 * 10 minutes (single instance; the dedupe-window check below is the
 * cross-instance backstop for identical creates).
 */
const idempotentResults = new Map<
  string,
  { at: number; result: Promise<ActionResult> }
>();
function cleanIdempotencyKey(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const key = value.trim();
  return /^[A-Za-z0-9-]{8,128}$/.test(key) ? key : null;
}
function runIdempotent(
  actor: Actor,
  action: string,
  key: string | undefined,
  fn: () => Promise<ActionResult>,
): Promise<ActionResult> {
  const clean = cleanIdempotencyKey(key);
  if (!clean) return fn();
  const mapKey = `${actor.userId}:${action}:${clean}`;
  const now = Date.now();
  for (const [k, v] of idempotentResults) {
    if (now - v.at > 600_000) idempotentResults.delete(k);
  }
  const existing = idempotentResults.get(mapKey);
  if (existing) return existing.result;
  const result = fn();
  idempotentResults.set(mapKey, { at: now, result });
  // A failed attempt may be retried with the same key.
  result.then(
    (r) => {
      if ('error' in r) idempotentResults.delete(mapKey);
    },
    () => idempotentResults.delete(mapKey),
  );
  return result;
}

/** Identical create within this window is treated as a double-submit. */
const DEDUPE_WINDOW_MS = 15_000;
function withinDedupeWindow(iso: string): boolean {
  const t = Date.parse(iso);
  return Number.isFinite(t) && Date.now() - t < DEDUPE_WINDOW_MS;
}

function revalidateVenture(): void {
  revalidatePath('/dashboard');
  revalidatePath('/dashboard/venture');
}

/** Trimmed string within max length, or null when invalid. */
function cleanString(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length > max) return null;
  return trimmed;
}

function cleanSymbol(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const symbol = value.trim().toUpperCase();
  return SYMBOL_RE.test(symbol) ? symbol : null;
}

function cleanBoundedNumber(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < 0 || value > max) return null;
  return value;
}

function cleanId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const id = value.trim();
  return id.length >= 1 && id.length <= 128 ? id : null;
}

type Validated<T> = { value: T } | { error: string };

function validateThesis(input: ThesisInput): Validated<ThesisInput> {
  if (!input || typeof input !== 'object') return { error: 'Invalid thesis.' };
  const title = cleanString(input.title, 200);
  if (!title) return { error: 'Title is required (max 200 characters).' };
  const body = cleanString(input.body ?? '', 5000);
  if (body === null) return { error: 'Body is too long (max 5000 characters).' };
  const horizon = cleanString(input.horizon ?? '', 100);
  if (horizon === null) return { error: 'Horizon is too long (max 100 characters).' };
  const conviction = input.conviction;
  if (
    typeof conviction !== 'number' ||
    !Number.isInteger(conviction) ||
    conviction < 1 ||
    conviction > 5
  ) {
    return { error: 'Conviction must be an integer from 1 to 5.' };
  }
  return { value: { title, body, conviction, horizon } };
}

function validateWatchlist(input: WatchlistInput): Validated<WatchlistInput> {
  if (!input || typeof input !== 'object') return { error: 'Invalid watchlist entry.' };
  const symbol = cleanSymbol(input.symbol);
  if (!symbol) {
    return { error: 'Symbol must be 1-12 characters: A-Z, 0-9, dot, dash, or slash.' };
  }
  const label = cleanString(input.label ?? '', 100);
  if (label === null) return { error: 'Label is too long (max 100 characters).' };
  const note = cleanString(input.note ?? '', 1000);
  if (note === null) return { error: 'Note is too long (max 1000 characters).' };
  return { value: { symbol, label, note } };
}

function validatePosition(input: PositionInput): Validated<PositionInput> {
  if (!input || typeof input !== 'object') return { error: 'Invalid position.' };
  const symbol = cleanSymbol(input.symbol);
  if (!symbol) {
    return { error: 'Symbol must be 1-12 characters: A-Z, 0-9, dot, dash, or slash.' };
  }
  const quantity = cleanBoundedNumber(input.quantity, MAX_QUANTITY);
  if (quantity === null) return { error: 'Quantity must be a finite number ≥ 0.' };
  const costBasis = cleanBoundedNumber(input.costBasis, MAX_COST_BASIS);
  if (costBasis === null) return { error: 'Cost basis must be a finite number ≥ 0.' };
  const note = cleanString(input.note ?? '', 1000);
  if (note === null) return { error: 'Note is too long (max 1000 characters).' };
  return { value: { symbol, quantity, costBasis, note } };
}

function mapStoreError(err: unknown, fallback: string): ActionResult {
  const message = err instanceof Error ? err.message : '';
  if (message === 'watchlist-duplicate') {
    return fail('That symbol is already on your watchlist.');
  }
  if (message === 'user-not-found') return fail('Not signed in, or write rate limit hit — wait a minute.');
  console.error('venture action failed:', err);
  return fail(fallback);
}

// ---------------------------------------------------------------------------
// Thesis
// ---------------------------------------------------------------------------

export async function createThesis(
  input: ThesisInput,
  idempotencyKey?: string,
): Promise<ActionResult> {
  const actor = await requireActor();
  if (!actor) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const validated = validateThesis(input);
  if ('error' in validated) return fail(validated.error);
  const value = validated.value;
  if (await alreadyApplied(actor, idempotencyKey)) return { ok: true };
  return runIdempotent(actor, 'thesis.create', idempotencyKey, async () => {
    try {
      // Dedupe window: identical thesis created seconds ago = double-submit.
      const recent = await store.listTheses(actor.userId);
      const dupe = recent.find(
        (t) =>
          t.title === value.title &&
          t.body === value.body &&
          t.conviction === value.conviction &&
          t.horizon === value.horizon &&
          withinDedupeWindow(t.createdAt),
      );
      if (dupe) return { ok: true };
      const thesis = await store.createThesis(actor.userId, value, cleanIdempotencyKey(idempotencyKey));
      await audit(actor, 'thesis.create', 'thesis', `${thesis.id} ${thesis.title}`, value, cleanIdempotencyKey(idempotencyKey));
    } catch (err) {
      return mapStoreError(err, 'Could not save thesis. Try again.');
    }
    revalidateVenture();
    return { ok: true };
  });
}

export async function updateThesis(id: string, input: ThesisInput): Promise<ActionResult> {
  const actor = await requireActor();
  if (!actor) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const clean = cleanId(id);
  if (!clean) return fail('Invalid thesis id.');
  const validated = validateThesis(input);
  if ('error' in validated) return fail(validated.error);
  try {
    const thesis = await store.updateThesis(actor.userId, clean, validated.value);
    if (!thesis) return fail('Thesis not found.');
    await audit(actor, 'thesis.update', 'thesis', `${thesis.id} ${thesis.title}`, validated.value);
  } catch (err) {
    return mapStoreError(err, 'Could not update thesis. Try again.');
  }
  revalidateVenture();
  return { ok: true };
}

export async function deleteThesis(id: string): Promise<ActionResult> {
  const actor = await requireActor();
  if (!actor) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const clean = cleanId(id);
  if (!clean) return fail('Invalid thesis id.');
  try {
    const deleted = await store.deleteThesis(actor.userId, clean);
    if (!deleted) return fail('Thesis not found.');
    await audit(actor, 'thesis.delete', 'thesis', clean, { id: clean });
  } catch (err) {
    return mapStoreError(err, 'Could not delete thesis. Try again.');
  }
  revalidateVenture();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Watchlist
// ---------------------------------------------------------------------------

export async function addWatchlist(
  input: WatchlistInput,
  idempotencyKey?: string,
): Promise<ActionResult> {
  const actor = await requireActor();
  if (!actor) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const validated = validateWatchlist(input);
  if ('error' in validated) return fail(validated.error);
  if (await alreadyApplied(actor, idempotencyKey)) return { ok: true };
  return runIdempotent(actor, 'watchlist.add', idempotencyKey, async () => {
    try {
      const entry = await store.addWatchlistEntry(
        actor.userId,
        validated.value,
        cleanIdempotencyKey(idempotencyKey),
      );
      await audit(
        actor,
        'watchlist.add',
        'watchlist',
        `${entry.id} ${entry.symbol}`,
        validated.value,
        cleanIdempotencyKey(idempotencyKey),
      );
    } catch (err) {
      return mapStoreError(err, 'Could not add to watchlist. Try again.');
    }
    revalidateVenture();
    return { ok: true };
  });
}

export async function removeWatchlist(id: string): Promise<ActionResult> {
  const actor = await requireActor();
  if (!actor) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const clean = cleanId(id);
  if (!clean) return fail('Invalid watchlist id.');
  try {
    const removed = await store.removeWatchlistEntry(actor.userId, clean);
    if (!removed) return fail('Watchlist entry not found.');
    await audit(actor, 'watchlist.remove', 'watchlist', clean, { id: clean });
  } catch (err) {
    return mapStoreError(err, 'Could not remove watchlist entry. Try again.');
  }
  revalidateVenture();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Positions
// ---------------------------------------------------------------------------

export async function addPosition(
  input: PositionInput,
  idempotencyKey?: string,
): Promise<ActionResult> {
  const actor = await requireActor();
  if (!actor) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const validated = validatePosition(input);
  if ('error' in validated) return fail(validated.error);
  const value = validated.value;
  if (await alreadyApplied(actor, idempotencyKey)) return { ok: true };
  return runIdempotent(actor, 'position.create', idempotencyKey, async () => {
    try {
      const recent = await store.listPositions(actor.userId);
      const dupe = recent.find(
        (pos) =>
          pos.symbol === value.symbol &&
          pos.quantity === value.quantity &&
          pos.costBasis === value.costBasis &&
          pos.note === value.note &&
          withinDedupeWindow(pos.createdAt),
      );
      if (dupe) return { ok: true };
      const position = await store.createPosition(actor.userId, value, cleanIdempotencyKey(idempotencyKey));
      await audit(actor, 'position.create',
        'position',
        `${position.id} ${position.symbol} qty=${position.quantity} cost=${position.costBasis}`,
        value,
        cleanIdempotencyKey(idempotencyKey),
      );
    } catch (err) {
      return mapStoreError(err, 'Could not save position. Try again.');
    }
    revalidateVenture();
    return { ok: true };
  });
}

export async function updatePosition(id: string, input: PositionInput): Promise<ActionResult> {
  const actor = await requireActor();
  if (!actor) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const clean = cleanId(id);
  if (!clean) return fail('Invalid position id.');
  const validated = validatePosition(input);
  if ('error' in validated) return fail(validated.error);
  try {
    const position = await store.updatePosition(actor.userId, clean, validated.value);
    if (!position) return fail('Position not found.');
    await audit(actor, 'position.update',
      'position',
      `${position.id} ${position.symbol} qty=${position.quantity} cost=${position.costBasis}`,
      validated.value,
    );
  } catch (err) {
    return mapStoreError(err, 'Could not update position. Try again.');
  }
  revalidateVenture();
  return { ok: true };
}

export async function deletePosition(id: string): Promise<ActionResult> {
  const actor = await requireActor();
  if (!actor) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const clean = cleanId(id);
  if (!clean) return fail('Invalid position id.');
  try {
    const deleted = await store.deletePosition(actor.userId, clean);
    if (!deleted) return fail('Position not found.');
    await audit(actor, 'position.delete', 'position', clean, { id: clean });
  } catch (err) {
    return mapStoreError(err, 'Could not delete position. Try again.');
  }
  revalidateVenture();
  return { ok: true };
}
