import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Read-only v1 feed for a headless trading bot.
 *
 * Maps the same server-side news, resilience, Coinbase, and Polymarket
 * snapshots the terminal already fetches. Empty sections stay empty —
 * nothing is invented. No user, session, watchlist, or ledger fields.
 *
 * Provenance on this feed uses DELAYED for the terminal's CACHED label
 * so a cache hit is never reported as LIVE.
 */

export type FeedProvenance = 'LIVE' | 'DELAYED' | 'MODEL' | 'STALE' | 'OFFLINE';
export type AlertLevel = 'WATCH' | 'ELEVATED' | 'GRAY_SWAN';
export type SourceStatus =
  | 'LIVE'
  | 'CACHED'
  | 'STALE'
  | 'OFFLINE'
  | 'MODEL'
  | 'UNAVAILABLE';

export interface FeedHeadline {
  id: string;
  headline: string;
  source: string;
  url: string;
  as_of: string | null;
  provenance: FeedProvenance;
}

export interface FeedAlert {
  id: string;
  level: AlertLevel;
  title: string;
  detail: string;
  as_of: string;
  provenance: FeedProvenance;
}

export interface FeedMarket {
  symbol: string;
  last: number;
  change_pct: number | null;
  as_of: string | null;
  provenance: FeedProvenance;
}

export interface FeedCatalyst {
  id: string;
  question: string;
  probability: number;
  change_24h: number | null;
  as_of: string | null;
  provenance: FeedProvenance;
}

export interface FeedV1 {
  feed: 'v1';
  as_of: string;
  provenance: FeedProvenance;
  headlines: FeedHeadline[];
  alerts: FeedAlert[];
  markets: FeedMarket[];
  catalysts: FeedCatalyst[];
}

export interface FeedNewsItem {
  title: string;
  link: string;
  source: string;
  publishedAt: string | null;
}

export interface FeedSpotQuote {
  label: string;
  priceUsd: number;
  change24hPct: number | null;
}

export interface FeedAlertItem {
  id: string;
  title: string;
  severityLabel: string;
  magnitude: number | null;
  place: string;
  time: string;
}

export interface FeedOddsMarket {
  question: string;
  slug: string;
  probabilityPct: number;
  change24hPp: number | null;
}

export interface FeedSources {
  news: {
    status: SourceStatus;
    asOf: string | null;
    data: { items: FeedNewsItem[]; overflowItems: FeedNewsItem[] };
  };
  markets: {
    status: SourceStatus;
    asOf: string | null;
    data: FeedSpotQuote[];
  };
  alerts: {
    status: SourceStatus;
    asOf: string | null;
    data: { items: FeedAlertItem[] };
  };
  odds: {
    status: SourceStatus;
    asOf: string | null;
    data: FeedOddsMarket[];
  };
}

const FEED_CACHE_MS = 15_000;
const FEED_RATE_LIMIT = 30;
const FEED_RATE_WINDOW_MS = 60_000;

let cachedFeed: { at: number; body: FeedV1 } | null = null;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function mapFeedProvenance(status: SourceStatus): FeedProvenance {
  if (status === 'CACHED') return 'DELAYED';
  if (status === 'LIVE' || status === 'STALE' || status === 'OFFLINE' || status === 'MODEL') {
    return status;
  }
  return 'OFFLINE';
}

function constantTimeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

function configuredFeedToken(): string | null {
  const raw = process.env.CAVE_FEED_TOKEN;
  if (typeof raw !== 'string') return null;
  const token = raw.trim();
  return token.length > 0 ? token : null;
}

export type FeedAuthResult = { ok: true } | { ok: false; status: 401 | 503 };

/**
 * Bearer token vs CAVE_FEED_TOKEN. Unset/blank env fails closed with 503.
 * Missing or wrong token is 401. The token is never logged.
 */
export function authorizeFeedRequest(req: Request): FeedAuthResult {
  const expected = configuredFeedToken();
  if (!expected) return { ok: false, status: 503 };
  const header = req.headers.get('authorization');
  if (!header) return { ok: false, status: 401 };
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  if (!match) return { ok: false, status: 401 };
  if (!constantTimeEqual(match[1], expected)) return { ok: false, status: 401 };
  return { ok: true };
}

function clientKey(req: Request): string {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'local'
  );
}

/** 30 requests per minute per client IP, in-memory (same limits as auth). */
export function feedRateLimit(req: Request): boolean {
  const key = clientKey(req);
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    rateBuckets.set(key, { count: 1, resetAt: now + FEED_RATE_WINDOW_MS });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= FEED_RATE_LIMIT;
}

export function resetFeedStateForTests(): void {
  cachedFeed = null;
  rateBuckets.clear();
}

function headlineId(url: string): string {
  return createHash('sha256').update(url).digest('hex').slice(0, 16);
}

function alertLevel(item: FeedAlertItem): AlertLevel {
  const sev = item.severityLabel;
  if (
    sev.startsWith('Extreme') ||
    sev.includes('TSUNAMI') ||
    (item.magnitude !== null && item.magnitude >= 6)
  ) {
    return 'GRAY_SWAN';
  }
  if (sev.startsWith('Severe') || (item.magnitude !== null && item.magnitude >= 5)) {
    return 'ELEVATED';
  }
  return 'WATCH';
}

function combineProvenance(parts: FeedProvenance[]): FeedProvenance {
  if (parts.length === 0 || parts.every((p) => p === 'OFFLINE')) return 'OFFLINE';
  if (parts.some((p) => p === 'MODEL')) return 'MODEL';
  if (parts.some((p) => p === 'STALE')) return 'STALE';
  if (parts.some((p) => p === 'OFFLINE' || p === 'DELAYED')) return 'DELAYED';
  return 'LIVE';
}

export function buildFeedV1(
  sources: FeedSources,
  asOf: string = new Date().toISOString(),
): FeedV1 {
  const newsProv = mapFeedProvenance(sources.news.status);
  const marketProv = mapFeedProvenance(sources.markets.status);
  const alertProv = mapFeedProvenance(sources.alerts.status);
  const oddsProv = mapFeedProvenance(sources.odds.status);

  const headlines: FeedHeadline[] =
    newsProv === 'OFFLINE'
      ? []
      : [...sources.news.data.items, ...sources.news.data.overflowItems].map((item) => ({
          id: headlineId(item.link),
          headline: item.title,
          source: item.source,
          url: item.link,
          as_of: item.publishedAt ?? sources.news.asOf,
          provenance: newsProv,
        }));

  const alerts: FeedAlert[] =
    alertProv === 'OFFLINE'
      ? []
      : sources.alerts.data.items.map((item) => ({
          id: item.id,
          level: alertLevel(item),
          title: item.title,
          detail: `${item.severityLabel} · ${item.place}`,
          as_of: item.time,
          provenance: alertProv,
        }));

  const markets: FeedMarket[] =
    marketProv === 'OFFLINE'
      ? []
      : sources.markets.data.map((q) => ({
          symbol: q.label,
          last: q.priceUsd,
          change_pct: q.change24hPct,
          as_of: sources.markets.asOf,
          provenance: marketProv,
        }));

  const catalysts: FeedCatalyst[] =
    oddsProv === 'OFFLINE'
      ? []
      : sources.odds.data.map((m) => ({
          id: m.slug,
          question: m.question,
          probability: m.probabilityPct,
          change_24h: m.change24hPp,
          as_of: sources.odds.asOf,
          provenance: oddsProv,
        }));

  return {
    feed: 'v1',
    as_of: asOf,
    provenance: combineProvenance([newsProv, marketProv, alertProv, oddsProv]),
    headlines,
    alerts,
    markets,
    catalysts,
  };
}

/** Assemble the feed, reusing a snapshot for about 15 seconds. */
export async function getFeedV1(load: () => Promise<FeedSources>): Promise<FeedV1> {
  const now = Date.now();
  if (cachedFeed && now - cachedFeed.at < FEED_CACHE_MS) {
    return cachedFeed.body;
  }
  const body = buildFeedV1(await load());
  cachedFeed = { at: now, body };
  return body;
}

export const FEED_CACHE_SECONDS = 15;
