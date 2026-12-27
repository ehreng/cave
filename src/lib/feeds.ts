import { unstable_cache } from 'next/cache';
import type { ProvenanceStatus } from '@/app/components/ProvenanceBadge';

/**
 * Server-side data layer for the NOW dashboard.
 *
 * Provenance discipline (AGENTS.md golden rule 1): every result carries
 * status (LIVE / CACHED / OFFLINE), source, and as_of — the time the
 * upstream fetch actually completed, stored inside the cached value so
 * a cache hit never masquerades as a fresh fetch. On any failure the
 * panel renders OFFLINE/empty; stale data is never shown as live.
 * Failures throw inside the cached function so they are not cached.
 *
 * External origins (server-side fetch only, no client scripts/trackers,
 * CSP unchanged): gamma-api.polymarket.com, feeds.bbci.co.uk,
 * feeds.npr.org, www.aljazeera.com, api.coinbase.com. All public,
 * no-key endpoints verified 2026-12-27. Stooq's CSV quote endpoint
 * returned 404 for every symbol tested that day, so Brent/WTI/yields/
 * VIX/gold stay OFFLINE until a reliable free source verifies.
 */

export interface FeedResult<T> {
  status: ProvenanceStatus;
  source: string;
  /** ISO timestamp of the upstream fetch, null when OFFLINE. */
  asOf: string | null;
  data: T;
}

const FETCH_TIMEOUT_MS = 5000;
/** as_of younger than this at render time counts as LIVE, else CACHED. */
const LIVE_WINDOW_MS = 15_000;

function statusFor(asOfIso: string): ProvenanceStatus {
  return Date.now() - Date.parse(asOfIso) <= LIVE_WINDOW_MS
    ? 'LIVE'
    : 'CACHED';
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { accept: 'application/json, application/rss+xml, text/xml' },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`upstream ${res.status} for ${url}`);
  return res.text();
}

function offline<T>(source: string, empty: T): FeedResult<T> {
  return { status: 'OFFLINE', source, asOf: null, data: empty };
}

/* ---------------- ODDS · Polymarket Gamma API ---------------- */

export interface OddsMarket {
  question: string;
  slug: string;
  /** Leading outcome label, e.g. "Yes". */
  outcome: string;
  /** Leading outcome probability, 0–100. */
  probabilityPct: number;
  volume24hUsd: number;
}

const ODDS_URL =
  'https://gamma-api.polymarket.com/markets' +
  '?active=true&closed=false&limit=24&order=volume24hr&ascending=false';
const ODDS_TTL_S = 60;
const ODDS_SHOWN = 6;

function parseJsonStringArray(value: unknown): string[] | null {
  if (typeof value !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return null;
    return parsed.map((v) => String(v));
  } catch {
    return null;
  }
}

async function fetchOdds(): Promise<{ asOf: string; markets: OddsMarket[] }> {
  const raw: unknown = JSON.parse(await fetchText(ODDS_URL));
  if (!Array.isArray(raw)) throw new Error('gamma: expected array');
  const markets: OddsMarket[] = [];
  for (const entry of raw) {
    if (markets.length >= ODDS_SHOWN) break;
    if (typeof entry !== 'object' || entry === null) continue;
    const m = entry as Record<string, unknown>;
    const question = typeof m.question === 'string' ? m.question : null;
    const slug = typeof m.slug === 'string' ? m.slug : null;
    const outcomes = parseJsonStringArray(m.outcomes);
    const prices = parseJsonStringArray(m.outcomePrices);
    const volume24h = Number(m.volume24hr);
    if (!question || !slug || !outcomes || !prices) continue;
    if (outcomes.length === 0 || outcomes.length !== prices.length) continue;
    let best = -1;
    let bestPrice = -1;
    prices.forEach((p, i) => {
      const n = Number(p);
      if (Number.isFinite(n) && n > bestPrice) {
        bestPrice = n;
        best = i;
      }
    });
    if (best < 0 || bestPrice < 0 || bestPrice > 1) continue;
    markets.push({
      question,
      slug,
      outcome: outcomes[best],
      probabilityPct: bestPrice * 100,
      volume24hUsd: Number.isFinite(volume24h) ? volume24h : 0,
    });
  }
  if (markets.length === 0) throw new Error('gamma: no valid markets');
  return { asOf: new Date().toISOString(), markets };
}

const cachedOdds = unstable_cache(fetchOdds, ['cave-odds'], {
  revalidate: ODDS_TTL_S,
});

export async function getOdds(): Promise<FeedResult<OddsMarket[]>> {
  try {
    const { asOf, markets } = await cachedOdds();
    return {
      status: statusFor(asOf),
      source: 'Polymarket Gamma',
      asOf,
      data: markets,
    };
  } catch {
    return offline('Polymarket Gamma', []);
  }
}

/* ---------------- NEWS · public RSS ---------------- */

export interface NewsItem {
  title: string;
  link: string;
  source: string;
  /** ISO publish time, null if the feed omitted/unparseable. */
  publishedAt: string | null;
}

export interface NewsData {
  items: NewsItem[];
  /** Items beyond the shown cap. */
  overflow: number;
  /** Feeds that failed this cycle (panel still shows the rest). */
  failedSources: string[];
}

const NEWS_FEEDS: { source: string; url: string }[] = [
  { source: 'BBC World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
  { source: 'NPR', url: 'https://feeds.npr.org/1001/rss.xml' },
  { source: 'Al Jazeera', url: 'https://www.aljazeera.com/xml/rss/all.xml' },
];
const NEWS_TTL_S = 300;
const NEWS_SHOWN = 12;

function decodeXml(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) =>
      String.fromCodePoint(Number(n)),
    )
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n: string) =>
      String.fromCodePoint(parseInt(n, 16)),
    )
    .replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, '')
    .trim();
}

function tagText(block: string, tag: string): string | null {
  const match = block.match(
    new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`),
  );
  if (!match) return null;
  const text = decodeXml(match[1]);
  return text.length > 0 ? text : null;
}

/** Minimal defensive RSS 2.0 item parser; malformed items are skipped. */
function parseRss(xml: string, source: string): NewsItem[] {
  const items: NewsItem[] = [];
  const blocks = xml.match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/g) ?? [];
  for (const block of blocks) {
    const title = tagText(block, 'title');
    const link = tagText(block, 'link');
    if (!title || !link || !/^https?:\/\//.test(link)) continue;
    const pub = tagText(block, 'pubDate') ?? tagText(block, 'dc:date');
    const ts = pub ? Date.parse(pub) : NaN;
    items.push({
      title,
      link,
      source,
      publishedAt: Number.isFinite(ts) ? new Date(ts).toISOString() : null,
    });
  }
  return items;
}

async function fetchNews(): Promise<{ asOf: string; news: NewsData }> {
  const results = await Promise.allSettled(
    NEWS_FEEDS.map(async (feed) => ({
      source: feed.source,
      items: parseRss(await fetchText(feed.url), feed.source),
    })),
  );
  const all: NewsItem[] = [];
  const failedSources: string[] = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled' && r.value.items.length > 0) {
      all.push(...r.value.items);
    } else {
      failedSources.push(NEWS_FEEDS[i].source);
    }
  });
  if (all.length === 0) throw new Error('news: all feeds failed');
  const seen = new Set<string>();
  const deduped = all.filter((item) => {
    if (seen.has(item.link)) return false;
    seen.add(item.link);
    return true;
  });
  deduped.sort((a, b) =>
    (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''),
  );
  return {
    asOf: new Date().toISOString(),
    news: {
      items: deduped.slice(0, NEWS_SHOWN),
      overflow: Math.max(0, deduped.length - NEWS_SHOWN),
      failedSources,
    },
  };
}

const cachedNews = unstable_cache(fetchNews, ['cave-news'], {
  revalidate: NEWS_TTL_S,
});

export async function getNews(): Promise<FeedResult<NewsData>> {
  try {
    const { asOf, news } = await cachedNews();
    return {
      status: statusFor(asOf),
      source: 'BBC · NPR · Al Jazeera RSS',
      asOf,
      data: news,
    };
  } catch {
    return offline('BBC · NPR · Al Jazeera RSS', {
      items: [],
      overflow: 0,
      failedSources: NEWS_FEEDS.map((f) => f.source),
    });
  }
}

/* ---------------- MARKETS · Coinbase public spot ---------------- */

export interface SpotQuote {
  pair: string;
  priceUsd: number;
}

const SPOT_PAIRS = ['BTC-USD', 'ETH-USD'];
const MARKETS_TTL_S = 60;

async function fetchSpot(
  pair: string,
): Promise<SpotQuote> {
  const raw: unknown = JSON.parse(
    await fetchText(`https://api.coinbase.com/v2/prices/${pair}/spot`),
  );
  const amount = Number(
    (raw as { data?: { amount?: unknown } })?.data?.amount,
  );
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error(`coinbase: bad amount for ${pair}`);
  }
  return { pair, priceUsd: amount };
}

async function fetchMarkets(): Promise<{ asOf: string; quotes: SpotQuote[] }> {
  const results = await Promise.allSettled(SPOT_PAIRS.map(fetchSpot));
  const quotes = results
    .filter(
      (r): r is PromiseFulfilledResult<SpotQuote> => r.status === 'fulfilled',
    )
    .map((r) => r.value);
  if (quotes.length === 0) throw new Error('coinbase: all quotes failed');
  return { asOf: new Date().toISOString(), quotes };
}

const cachedMarkets = unstable_cache(fetchMarkets, ['cave-markets'], {
  revalidate: MARKETS_TTL_S,
});

export async function getMarkets(): Promise<FeedResult<SpotQuote[]>> {
  try {
    const { asOf, quotes } = await cachedMarkets();
    return {
      status: statusFor(asOf),
      source: 'Coinbase spot',
      asOf,
      data: quotes,
    };
  } catch {
    return offline('Coinbase spot', []);
  }
}
