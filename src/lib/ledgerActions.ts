'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { getSession } from '@/lib/auth';
import {
  getMarkets,
  getNews,
  getOdds,
  getResilience,
  getSpaceWeather,
  HOUSE_LIST_CAP,
} from '@/lib/feeds';
import {
  LedgerError,
  YOU_LINE_MAX,
  cleanYouLine,
  createCut,
  createDecision,
  createNote,
  createPrint,
  createSealLine,
  createTapePin,
  deleteNote,
  deletePrint,
  listCuts,
  listDecisions,
  listTape,
  readTapePayload,
  type PrintSide,
  type PrintUnit,
  type SourceStatus,
  type TapePayload,
} from '@/lib/ledger';
import { SEALS } from '@/lib/seals';
import { addAuditEntry, getUserById, type AuditMeta } from '@/lib/store';

/**
 * Writes for the seat ledger. Each action checks the session itself,
 * validates, then appends an audit row. Failures return { error }.
 */

export type LedgerActionResult = { ok: true; note?: string } | { error: string };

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
    if (err.message === 'cuts-full') return fail('The cut list is full. Export it.');
    if (err.message === 'lines-full') return fail('The sanctuary line list is full (100). Export it.');
    if (err.message === 'cut-missing') return fail('That cut is not on this passkey.');
    if (err.message === 'cut-decided') return fail('That cut already has a decision. Nothing was changed.');
    if (err.message === 'user-not-found') return fail('Not signed in.');
  }
  console.error('ledger action failed:', err);
  return fail(fallback);
}

function revalidateLedger(): void {
  revalidatePath('/dashboard/desk');
  revalidatePath('/dashboard/prints');
  revalidatePath('/dashboard/tape');
  revalidatePath('/dashboard/sanctuary');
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

function sourceStatus(status: string): SourceStatus {
  if (
    status === 'LIVE' ||
    status === 'CACHED' ||
    status === 'STALE' ||
    status === 'OFFLINE' ||
    status === 'UNAVAILABLE'
  ) {
    return status;
  }
  throw new Error('source slice cannot be MODEL');
}

function takeYouLine(value: unknown): { line: string | null } | { error: string } {
  if (value === undefined || value === null) return { line: null };
  if (typeof value !== 'string') return { error: 'The line has to be text. Nothing was pinned.' };
  const blank = value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!blank) return { line: null };
  const line = cleanYouLine(value);
  if (!line) {
    return { error: `The line is longer than ${YOU_LINE_MAX} characters. Nothing was pinned.` };
  }
  return { line };
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => canonical(item)).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function boardPayload(
  odds: Awaited<ReturnType<typeof getOdds>>,
  news: Awaited<ReturnType<typeof getNews>>,
  markets: Awaited<ReturnType<typeof getMarkets>>,
  ground: Awaited<ReturnType<typeof getResilience>>,
  space: Awaited<ReturnType<typeof getSpaceWeather>>,
  youLine: string | null,
): TapePayload {
  const hazards = ground.data.items.slice(0, HOUSE_LIST_CAP);
  const wires = news.data.items.slice(0, HOUSE_LIST_CAP);
  const sw = space.data;
  const payload: TapePayload = {
    version: 1,
    odds: {
      status: sourceStatus(odds.status),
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
      status: sourceStatus(news.status),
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
      status: sourceStatus(markets.status),
      source: markets.source,
      asOf: markets.asOf,
      rows: markets.data.map((q) => ({
        pair: q.pair,
        label: q.label,
        priceUsd: q.priceUsd,
        change24hPct: q.change24hPct,
      })),
    },
    situation: {
      ground: {
        status: sourceStatus(ground.status),
        source: ground.source,
        asOf: ground.asOf,
        failedSources: ground.data.failedSources,
        counts: ground.data.counts,
        omitted: Math.max(0, ground.data.items.length - hazards.length),
        rows: hazards.map((item) => ({
          id: item.id,
          kind: item.kind,
          source: item.source,
          title: item.title,
          severityLabel: item.severityLabel,
          place: item.place,
          time: item.time,
          link: item.link.startsWith('https://') ? item.link : null,
          scope: item.scope,
        })),
      },
      space: {
        status: sourceStatus(space.status),
        source: space.source,
        asOf: space.asOf,
        reading: {
          radio: sw.radio,
          solar: sw.solar,
          geomagnetic: sw.geomagnetic,
          radioText: sw.radioText,
          solarText: sw.solarText,
          geomagneticText: sw.geomagneticText,
          forecastGeomagnetic: sw.forecastGeomagnetic,
          forecastText: sw.forecastText,
          forecastDate: sw.forecastDate,
          kp: sw.kp,
          kpTime: sw.kpTime,
          alertCode: sw.alertCode,
          alertIssued: sw.alertIssued,
          alertLine: sw.alertLine,
        },
      },
      wires: {
        status: sourceStatus(news.status),
        source: news.source,
        asOf: news.asOf,
        overflow: news.data.overflow,
        failedSources: news.data.failedSources,
        omitted: Math.max(0, news.data.items.length - wires.length),
        rows: wires.map((item) => ({
          title: item.title,
          source: item.source,
          publishedAt: item.publishedAt,
          link: item.link.startsWith('https://') ? item.link : null,
        })),
      },
    },
    cave: { attached: false },
  };
  if (youLine) payload.you = { line: youLine };
  return payload;
}

export async function pinBoard(youInput?: string): Promise<LedgerActionResult> {
  const actor = await requireUser();
  if (!actor) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const you = takeYouLine(youInput);
  if ('error' in you) return fail(you.error);
  let payload: TapePayload & { situation: NonNullable<TapePayload['situation']> };
  try {
    const [odds, news, markets, ground, space] = await Promise.all([
      getOdds(),
      getNews(),
      getMarkets(),
      getResilience(),
      getSpaceWeather(),
    ]);
    const read = readTapePayload(boardPayload(odds, news, markets, ground, space, you.line));
    if (!read || read.situation === undefined || read.cave?.attached !== false) {
      return fail('Could not read the board. Nothing was pinned.');
    }
    payload = { ...read, situation: read.situation };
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
      canonical(prior.payload) === canonical(payload)
    ) {
      return { ok: true };
    }
    const pin = await createTapePin(actor.userId, payload);
    const situation = payload.situation;
    await addAuditEntry(
      actor.userId,
      'tape.pin',
      'tape',
      `${pin.id} odds ${payload.odds.status} news ${payload.news.status} markets ${payload.markets.status} ground ${situation.ground.status} space ${situation.space.status} you ${payload.you ? 'line' : 'none'}`,
      {
        ...actor.meta,
        summary: `Board pinned. Source odds ${payload.odds.status}, news ${payload.news.status}, markets ${payload.markets.status}, ground ${situation.ground.status}, space ${situation.space.status}. No model reading attached. ${payload.you ? 'You line kept.' : 'No you line.'}`,
      },
    );
  } catch (err) {
    return mapLedgerError(err, 'Could not pin the board. Try again.');
  }
  revalidateLedger();
  return { ok: true };
}

async function pendingCut(userId: string) {
  const [cuts, decisions] = await Promise.all([listCuts(userId), listDecisions(userId)]);
  const decided = new Set(decisions.map((row) => row.cutId));
  return { cuts, decisions, pending: cuts.find((cut) => !decided.has(cut.id)) };
}

export async function proposeCut(): Promise<LedgerActionResult> {
  const actor = await requireUser();
  if (!actor) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const { cuts, pending } = await pendingCut(actor.userId);
  if (pending) return { ok: true, note: 'A cut is already waiting. Accept it or hold it.' };
  const used = new Set(cuts.map((cut) => cut.sealId));
  const next = SEALS.find((seal) => !used.has(seal.id));
  if (!next) {
    return { ok: true, note: 'The sealed list in this build is complete. Nothing new was written.' };
  }
  try {
    const cut = await createCut(actor.userId, { sealId: next.id, title: next.title, body: next.body });
    await addAuditEntry(actor.userId, 'cut.propose', 'cut', `${cut.id} ${cut.sealId}`, {
      ...actor.meta,
      summary: `Cut proposed (MODEL): ${cut.title}. Nothing was deployed.`,
    });
  } catch (err) {
    return mapLedgerError(err, 'Could not propose the next cut. Nothing was written.');
  }
  revalidateLedger();
  return { ok: true, note: 'Next cut proposed. It is labeled MODEL. Nothing was deployed.' };
}

export async function acceptCut(): Promise<LedgerActionResult> {
  return decideCut('accept');
}

export async function holdCut(): Promise<LedgerActionResult> {
  return decideCut('hold');
}

async function decideCut(decision: 'accept' | 'hold'): Promise<LedgerActionResult> {
  const actor = await requireUser();
  if (!actor) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const { pending } = await pendingCut(actor.userId);
  if (!pending) return fail('No cut is waiting.');
  try {
    await createDecision(actor.userId, { cutId: pending.id, decision });
    await addAuditEntry(actor.userId, decision === 'accept' ? 'cut.accept' : 'cut.hold', 'cut', pending.id, {
      ...actor.meta,
      summary: `Cut ${decision === 'accept' ? 'accepted' : 'held'}: ${pending.title}. The proposal was not edited.`,
    });
  } catch (err) {
    return mapLedgerError(err, 'Could not record the decision. The cut was not changed.');
  }
  revalidateLedger();
  return {
    ok: true,
    note:
      decision === 'accept'
        ? `Accepted. ${pending.title} is open in this room.`
        : `Held. ${pending.title} stays closed.`,
  };
}

export async function saveSealLine(body: string): Promise<LedgerActionResult> {
  const actor = await requireUser();
  if (!actor) return fail('Not signed in, or write rate limit hit — wait a minute.');
  const { cuts, decisions } = await pendingCut(actor.userId);
  const accepted = new Set(
    decisions.filter((row) => row.decision === 'accept').map((row) => row.cutId),
  );
  const open = cuts.some((cut) => cut.sealId === 'line' && accepted.has(cut.id));
  if (!open) return fail('The sanctuary line is still sealed.');
  const line = cleanYouLine(body);
  if (!line) return fail(`The line has to be text, up to ${YOU_LINE_MAX} characters. Nothing was stored.`);
  try {
    const row = await createSealLine(actor.userId, line);
    await addAuditEntry(actor.userId, 'seal.line', 'seal', row.id, {
      ...actor.meta,
      summary: 'Sanctuary line kept. It is not a feed and it is not edited.',
    });
  } catch (err) {
    return mapLedgerError(err, 'Could not keep the line. Nothing new was confirmed.');
  }
  revalidateLedger();
  return { ok: true, note: 'Line kept. It is not edited afterward.' };
}
