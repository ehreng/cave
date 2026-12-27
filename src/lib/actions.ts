'use server';

import { revalidatePath } from 'next/cache';
import { getSession } from '@/lib/auth';
import * as store from '@/lib/store';
import type { PositionInput, ThesisInput, WatchlistInput } from '@/lib/store';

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

async function requireUserId(): Promise<string | null> {
  const session = await getSession();
  if (!session) return null;
  if (rateLimited(session.userId)) return null;
  return session.userId;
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

export async function createThesis(input: ThesisInput): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const validated = validateThesis(input);
  if ('error' in validated) return fail(validated.error);
  try {
    const thesis = await store.createThesis(userId, validated.value);
    await store.addAuditEntry(userId, 'thesis.create', 'thesis', `${thesis.id} ${thesis.title}`);
  } catch (err) {
    return mapStoreError(err, 'Could not save thesis. Try again.');
  }
  revalidateVenture();
  return { ok: true };
}

export async function updateThesis(id: string, input: ThesisInput): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const clean = cleanId(id);
  if (!clean) return fail('Invalid thesis id.');
  const validated = validateThesis(input);
  if ('error' in validated) return fail(validated.error);
  try {
    const thesis = await store.updateThesis(userId, clean, validated.value);
    if (!thesis) return fail('Thesis not found.');
    await store.addAuditEntry(userId, 'thesis.update', 'thesis', `${thesis.id} ${thesis.title}`);
  } catch (err) {
    return mapStoreError(err, 'Could not update thesis. Try again.');
  }
  revalidateVenture();
  return { ok: true };
}

export async function deleteThesis(id: string): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const clean = cleanId(id);
  if (!clean) return fail('Invalid thesis id.');
  try {
    const deleted = await store.deleteThesis(userId, clean);
    if (!deleted) return fail('Thesis not found.');
    await store.addAuditEntry(userId, 'thesis.delete', 'thesis', clean);
  } catch (err) {
    return mapStoreError(err, 'Could not delete thesis. Try again.');
  }
  revalidateVenture();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Watchlist
// ---------------------------------------------------------------------------

export async function addWatchlist(input: WatchlistInput): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const validated = validateWatchlist(input);
  if ('error' in validated) return fail(validated.error);
  try {
    const entry = await store.addWatchlistEntry(userId, validated.value);
    await store.addAuditEntry(userId, 'watchlist.add', 'watchlist', `${entry.id} ${entry.symbol}`);
  } catch (err) {
    return mapStoreError(err, 'Could not add to watchlist. Try again.');
  }
  revalidateVenture();
  return { ok: true };
}

export async function removeWatchlist(id: string): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const clean = cleanId(id);
  if (!clean) return fail('Invalid watchlist id.');
  try {
    const removed = await store.removeWatchlistEntry(userId, clean);
    if (!removed) return fail('Watchlist entry not found.');
    await store.addAuditEntry(userId, 'watchlist.remove', 'watchlist', clean);
  } catch (err) {
    return mapStoreError(err, 'Could not remove watchlist entry. Try again.');
  }
  revalidateVenture();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Positions
// ---------------------------------------------------------------------------

export async function addPosition(input: PositionInput): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const validated = validatePosition(input);
  if ('error' in validated) return fail(validated.error);
  try {
    const position = await store.createPosition(userId, validated.value);
    await store.addAuditEntry(
      userId,
      'position.create',
      'position',
      `${position.id} ${position.symbol} qty=${position.quantity} cost=${position.costBasis}`,
    );
  } catch (err) {
    return mapStoreError(err, 'Could not save position. Try again.');
  }
  revalidateVenture();
  return { ok: true };
}

export async function updatePosition(id: string, input: PositionInput): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const clean = cleanId(id);
  if (!clean) return fail('Invalid position id.');
  const validated = validatePosition(input);
  if ('error' in validated) return fail(validated.error);
  try {
    const position = await store.updatePosition(userId, clean, validated.value);
    if (!position) return fail('Position not found.');
    await store.addAuditEntry(
      userId,
      'position.update',
      'position',
      `${position.id} ${position.symbol} qty=${position.quantity} cost=${position.costBasis}`,
    );
  } catch (err) {
    return mapStoreError(err, 'Could not update position. Try again.');
  }
  revalidateVenture();
  return { ok: true };
}

export async function deletePosition(id: string): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const clean = cleanId(id);
  if (!clean) return fail('Invalid position id.');
  try {
    const deleted = await store.deletePosition(userId, clean);
    if (!deleted) return fail('Position not found.');
    await store.addAuditEntry(userId, 'position.delete', 'position', clean);
  } catch (err) {
    return mapStoreError(err, 'Could not delete position. Try again.');
  }
  revalidateVenture();
  return { ok: true };
}
