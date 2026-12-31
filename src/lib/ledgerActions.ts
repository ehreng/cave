'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { getSession } from '@/lib/auth';
import { getMarkets, getNews, getOdds } from '@/lib/feeds';
import {
  LedgerError,
  createNote,
  createPrint,
  createTapePin,
  deleteNote,
  deletePrint,
  listTape,
  type PrintSide,
  type PrintUnit,
  type TapePayload,
} from '@/lib/ledger';
import { addAuditEntry, getUserById, type AuditMeta } from '@/lib/store';

/**
 * Writes for the seat ledger. Each action checks the session itself,
 * validates, then appends an audit row. Failures return { error }.
 */

export type LedgerActionResult = { ok: true } | { error: string };

const writeHits = new Map<string, number[]>();

function fail(error: string): LedgerActionResult {
  return { error };
}

function rateLimited(userId: string): boolean {
  const now = Date.now();
  const hits = (writeHits.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (hits.length >= 30) return true;
  hits.push(now);
  writeHits.set(userId, hits);
  return false;
}

function cleanString(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length > max) return null;
  return trimmed;
}

function cleanId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const id = value.trim();
  return id.length >= 1 && id.length <= 80 ? id : null;
}

async function requireUser(): Promise<{ userId: string; username: string; meta: AuditMeta } | null> {
  const session = await getSession();
  if (!session) return null;
  if (rateLimited(session.userId)) return null;
  const user = await getUserById(session.userId);
  if (!user) return null;
  const ua = (await headers().catch(() => null))?.get('user-agent') ?? '';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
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
  return {
    userId: session.userId,
    username: session.username,
    meta: {
      actor: session.username,
      actorId: session.userId,
      deviceHint: `${browser}/${os}`.slice(0, 64),
      requestId: randomUUID(),
    },
  };
}

function mapLedgerError(err: unknown, fallback: string): LedgerActionResult {
  if (err instanceof LedgerError) {
    if (err.message === 'notes-full') return fail('Desk is full (200 notes). Export, then delete one.');
    if (err.message === 'prints-full') return fail('Print book is full (500 rows). Export, then delete one.');
    if (err.message === 'tape-full') {
      return fail('Tape is full (400 pins). It is append-only, so export it and keep the file.');
    }
    if (err.message === 'user-not-found') return fail('Not signed in.');
  }
  console.error('ledger action failed:', err);
  return fail(fallback);
}

function revalidateLedger(): void {
  revalidatePath('/dashboard/desk');
  revalidatePath('/dashboard/prints');
  revalidatePath('/dashboard/tape');
}

export async function saveNote(input: {
  title: string;
  body: string;
}): Promise<LedgerActionResult> {
  const actor = await requireUser();
  if (!actor) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const title = cleanString(input?.title, 200);
  if (!title) return fail('Title is required (max 200 characters).');
  const body = cleanString(input?.body ?? '', 8000);
  if (body === null) return fail('Note is too long (max 8000 characters).');
  if (!body) return fail('Write the note. An empty desk entry is not stored.');
  try {
    const note = await createNote(actor.userId, { title, body });
    await addAuditEntry(actor.userId, 'note.create', 'note', `${note.id} ${note.title}`, {
      ...actor.meta,
      summary: `Case note stored: ${note.title}`,
    });
  } catch (err) {
    return mapLedgerError(err, 'Could not store the note. Try again.');
  }
  revalidateLedger();
  return { ok: true };
}

export async function removeNote(id: string): Promise<LedgerActionResult> {
  const actor = await requireUser();
  if (!actor) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const clean = cleanId(id);
  if (!clean) return fail('Invalid note.');
  try {
    const removed = await deleteNote(actor.userId, clean);
    if (!removed) return fail('Note not found.');
    await addAuditEntry(actor.userId, 'note.delete', 'note', clean, {
      ...actor.meta,
      summary: 'Case note deleted',
    });
  } catch (err) {
    return mapLedgerError(err, 'Could not delete the note. Try again.');
  }
  revalidateLedger();
  return { ok: true };
}

const SIZE_RE = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,6})?$/;

export async function savePrint(input: {
  label: string;
  market: string;
  side: string;
  size: string;
  unit: string;
  observedAt: string;
  note: string;
}): Promise<LedgerActionResult> {
  const actor = await requireUser();
  if (!actor) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const label = cleanString(input?.label, 120);
  if (!label) return fail('Wallet label is required (max 120 characters).');
  const market = cleanString(input?.market, 300);
  if (!market) return fail('Market is required (max 300 characters).');
  const side: PrintSide | null =
    input?.side === 'YES' || input?.side === 'NO' || input?.side === 'UNKNOWN' ? input.side : null;
  if (!side) return fail('Side must be YES, NO, or UNKNOWN.');
  const size = cleanString(input?.size, 24);
  if (!size || !SIZE_RE.test(size)) {
    return fail('Size is the number you saw. Up to 12 digits and 6 decimal places. No score.');
  }
  const unit: PrintUnit | null = input?.unit === 'USDC' || input?.unit === 'SHARES' ? input.unit : null;
  if (!unit) return fail('Unit must be USDC or SHARES.');
  const observedRaw = cleanString(input?.observedAt, 40);
  const observedMs = observedRaw ? Date.parse(observedRaw) : NaN;
  if (!Number.isFinite(observedMs)) return fail('Observed time is required.');
  if (observedMs > Date.now() + 5 * 60_000) return fail('Observed time is in the future.');
  if (observedMs < Date.parse('2018-01-01T00:00:00Z')) {
    return fail('Observed time is before 2018. Check the clock you typed.');
  }
  const note = cleanString(input?.note ?? '', 1000);
  if (note === null) return fail('Note is too long (max 1000 characters).');
  try {
    const row = await createPrint(actor.userId, {
      label,
      market,
      side,
      size,
      unit,
      observedAt: new Date(observedMs).toISOString(),
      note: note ?? '',
    });
    await addAuditEntry(actor.userId, 'print.create', 'print', `${row.id} ${row.label}`, {
      ...actor.meta,
      summary: `Wallet print stored (USER): ${row.label} ${row.side} ${row.size} ${row.unit}`,
    });
  } catch (err) {
    return mapLedgerError(err, 'Could not store the print. Try again.');
  }
  revalidateLedger();
  return { ok: true };
}

export async function removePrint(id: string): Promise<LedgerActionResult> {
  const actor = await requireUser();
  if (!actor) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const clean = cleanId(id);
  if (!clean) return fail('Invalid print.');
  try {
    const removed = await deletePrint(actor.userId, clean);
    if (!removed) return fail('Print not found.');
    await addAuditEntry(actor.userId, 'print.delete', 'print', clean, {
      ...actor.meta,
      summary: 'Wallet print deleted',
    });
  } catch (err) {
    return mapLedgerError(err, 'Could not delete the print. Try again.');
  }
  revalidateLedger();
  return { ok: true };
}

function boardPayload(
  odds: Awaited<ReturnType<typeof getOdds>>,
  news: Awaited<ReturnType<typeof getNews>>,
  markets: Awaited<ReturnType<typeof getMarkets>>,
): TapePayload {
  return {
    version: 1,
    odds: {
      status: odds.status,
      source: odds.source,
      asOf: odds.asOf,
      shown: Math.min(odds.data.length, 6),
      rows: odds.data.slice(0, 6).map((m) => ({
        question: m.question,
        outcome: m.outcome,
        probabilityPct: m.probabilityPct,
        volume24hUsd: m.volume24hUsd,
      })),
    },
    news: {
      status: news.status,
      source: news.source,
      asOf: news.asOf,
      overflow: news.data.overflow,
      failedSources: news.data.failedSources,
      rows: news.data.items.map((item) => ({
        title: item.title,
        source: item.source,
        publishedAt: item.publishedAt,
      })),
    },
    markets: {
      status: markets.status,
      source: markets.source,
      asOf: markets.asOf,
      rows: markets.data.map((q) => ({
        pair: q.pair,
        label: q.label,
        priceUsd: q.priceUsd,
        change24hPct: q.change24hPct,
      })),
    },
  };
}

export async function pinBoard(): Promise<LedgerActionResult> {
  const actor = await requireUser();
  if (!actor) return fail('Not signed in, or write rate limit hit — wait a minute.');
  let payload: TapePayload;
  try {
    const [odds, news, markets] = await Promise.all([getOdds(), getNews(), getMarkets()]);
    payload = boardPayload(odds, news, markets);
  } catch (err) {
    console.error('pin read failed:', err);
    return fail('Could not read the board. Nothing was pinned.');
  }
  try {
    const recent = await listTape(actor.userId, 1);
    const prior = recent[0];
    if (
      prior &&
      Date.now() - Date.parse(prior.pinnedAt) < 15_000 &&
      JSON.stringify(prior.payload) === JSON.stringify(payload)
    ) {
      return { ok: true };
    }
    const pin = await createTapePin(actor.userId, payload);
    await addAuditEntry(
      actor.userId,
      'tape.pin',
      'tape',
      `${pin.id} odds ${payload.odds.status} news ${payload.news.status} markets ${payload.markets.status}`,
      {
        ...actor.meta,
        summary: `Board pinned. Odds ${payload.odds.status}, news ${payload.news.status}, markets ${payload.markets.status}.`,
      },
    );
  } catch (err) {
    return mapLedgerError(err, 'Could not pin the board. Try again.');
  }
  revalidateLedger();
  return { ok: true };
}
