import { unstable_cache } from 'next/cache';
import type { ProvenanceStatus } from '@/app/components/ProvenanceBadge';

/**
 * Server-side data layer for the NOW dashboard.
 *
 * Provenance discipline (AGENTS.md golden rule 1): every result carries
 * status (LIVE / CACHED / OFFLINE / MODEL), source, and as_of — the time
 * the upstream fetch actually completed, stored inside the cached value
 * so a cache hit never masquerades as a fresh fetch. On any failure the
 * panel renders OFFLINE/empty; stale data is never shown as live.
 * Failures throw inside the cached function so they are not cached.
 * Daily series (Treasury, FRED) additionally carry their observation
 * date: as_of is fetch time, obsDate is the date the value describes —
 * the two are never conflated.
 *
 * External origins (server-side fetch only, no client scripts/trackers,
 * CSP unchanged; all public no-key, verified live 2026-12-27):
 * gamma-api.polymarket.com, feeds.bbci.co.uk, feeds.npr.org,
 * www.aljazeera.com, api.coinbase.com, api.exchange.coinbase.com,
 * earthquake.usgs.gov, api.weather.gov, home.treasury.gov,
 * fred.stlouisfed.org, services.swpc.noaa.gov. Rejected that day: Stooq CSV (404/timeout),
 * ReliefWeb v2 (403, unapproved appname), GDELT doc API (stale/noisy
 * results), FRED gold series GOLDAMGBD228NLBM (404 — PAXG tokenized-gold
 * proxy via Coinbase is used instead and labeled as a proxy).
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

/**
 * Provenance tier from as_of age vs the feed's own TTL:
 * LIVE (fresh fetch) → CACHED (within TTL) → STALE (past TTL; value
 * still shown with its as_of age, never silently as fresh or zero).
 * Fetch failure is OFFLINE with an explicit panel message.
 */
function statusFor(asOfIso: string, ttlSeconds: number): ProvenanceStatus {
  const ageMs = Date.now() - Date.parse(asOfIso);
  if (ageMs <= LIVE_WINDOW_MS) return 'LIVE';
  if (ageMs <= ttlSeconds * 1000) return 'CACHED';
  return 'STALE';
}

async function fetchText(
  url: string,
  headers: Record<string, string> = {},
  timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<string> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      accept: 'application/json, application/rss+xml, text/xml, text/csv',
      ...headers,
    },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`upstream ${res.status} for ${url}`);
  return res.text();
}

function offline<T>(source: string, empty: T): FeedResult<T> {
  return { status: 'OFFLINE', source, asOf: null, data: empty };
}

function numOrNull(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/* ---------------- ODDS · Polymarket Gamma API ----------------
 * Gamma /markets has no category/tags (verified 2026-12-27: `category`
 * absent, nested `events[]` carries no tags; tags live only on the much
 * heavier /events payload). Classification is therefore keyword-based
 * over question + event title, plus two structural signals from the
 * nested event: `gameId` (sports) and `electionType` (politics).
 * Ranking: fetch top 80 by 24h volume, classify, then order by
 * (tier, volume24h) where tier 0 = geopolitics/politics/macro,
 * tier 1 = other, tier 2 = sports/entertainment/esports or near-certain
 * longshots (leading prob > 98.5%). Within tier 0, markets resolving
 * > 365 days out sink below nearer ones (decision relevance). If fewer
 * than 3 tier-0 markets survive, fall back to plain volume order.
 * oneDayPriceChange/oneWeekPriceChange are Gamma's change for the first
 * ("Yes") outcome in probability points; for a binary market whose
 * leading outcome is the complement, the sign is flipped so the delta
 * describes the displayed leading outcome. Non-binary non-first leaders
 * get null rather than a guessed delta.
 */

export type OddsCategory = 'geopolitics' | 'politics' | 'macro' | 'other';

export interface OddsMarket {
  question: string;
  slug: string;
  /** Leading outcome label, e.g. "Yes". */
  outcome: string;
  /** Leading outcome probability, 0–100. */
  probabilityPct: number;
  volume24hUsd: number;
  category: OddsCategory;
  /** 24h change of the leading outcome, percentage points, if Gamma gave one. */
  change24hPp: number | null;
  /** 7d change of the leading outcome, percentage points, if Gamma gave one. */
  change7dPp: number | null;
  /** ISO resolution/end date from Gamma, null if absent. */
  endDate: string | null;
}

const ODDS_URL =
  'https://gamma-api.polymarket.com/markets' +
  '?active=true&closed=false&limit=80&order=volume24hr&ascending=false';
const ODDS_TTL_S = 60;
const ODDS_SHOWN = 6;

const GEO_WORDS = [
  'strike', 'invade', 'invasion', 'ceasefire', 'war ', 'missile',
  'nuclear', 'iran', 'israel', 'ukraine', 'russia', 'putin', 'china',
  'taiwan', 'cuba', 'venezuela', 'nato', 'military', 'troops', 'hostage',
  'sanction', 'coup', 'regime', 'north korea', 'gaza', 'lebanon',
  'syria', 'yemen', 'houthi', 'annex', 'blockade', 'airstrike',
  'peace deal', 'peace agreement', 'territory', 'border clash',
];
const POLITICS_WORDS = [
  'election', 'presidential', 'nomination', 'nominee', 'president',
  'congress', 'senate', 'governor', 'trump', 'biden', 'democrat',
  'republican', 'impeach', 'cabinet', 'supreme court', 'mayor',
  'primary', 'prime minister', 'parliament', 'referendum', 'shutdown',
  'debt ceiling', 'tariff', 'executive order', 'pardon', 'resign',
  'out as president', 'out as prime',
];
const MACRO_WORDS = [
  'fed ', 'federal reserve', 'rate cut', 'rate hike', 'interest rate',
  'inflation', 'cpi', 'gdp', 'recession', 'unemployment', 'jobs report',
  'opec', 'oil price', 'crude', 'treasury', 'yield', 's&p', 'nasdaq',
  'dow jones', 'stock market', 'gold price', 'dollar index', 'bitcoin price',
  'ethereum price', 'etf', 'ipo',
];
const PENALTY_WORDS = [
  ' vs ', ' vs. ', ' fc ', 'win on ', 'league', 'dota', 'esports',
  'movie', 'grossing', 'album', 'box office', 'oscar', 'grammy',
  'nfl', 'nba', 'mlb', 'nhl', 'soccer', 'tennis', 'golf', 'boxing',
  'ufc', 'spread:', 'over/under', 'touchdown', 'championship game',
  'super bowl', 'world cup', 'olympic', 'celebrity', 'kardashian',
  'youtube', 'tiktok', 'satoshi', 'game 1 winner', 'game 2 winner',
  'game 3 winner', 'game 4 winner', 'game 5 winner', 'match winner',
  'grand prix', 'formula 1', 'f1 ',
];

function classifyOdds(
  text: string,
  event: Record<string, unknown> | null,
): { category: OddsCategory; penalized: boolean } {
  const t = ` ${text.toLowerCase()} `;
  const has = (words: string[]) => words.some((w) => t.includes(w));
  const penalized =
    has(PENALTY_WORDS) ||
    (event !== null && typeof event.gameId === 'string' && event.gameId !== '');
  if (has(GEO_WORDS)) return { category: 'geopolitics', penalized };
  if (
    has(POLITICS_WORDS) ||
    (event !== null && typeof event.electionType === 'string')
  ) {
    return { category: 'politics', penalized };
  }
  if (has(MACRO_WORDS)) return { category: 'macro', penalized };
  return { category: 'other', penalized };
}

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

/** Gamma change fields describe outcome[0]; flip for binary complement. */
function leadingChangePp(
  raw: unknown,
  bestIdx: number,
  outcomeCount: number,
): number | null {
  const n = numOrNull(raw);
  if (n === null) return null;
  if (bestIdx === 0) return n * 100;
  if (outcomeCount === 2) return -n * 100;
  return null;
}

async function fetchOdds(): Promise<{ asOf: string; markets: OddsMarket[] }> {
  const raw: unknown = JSON.parse(await fetchText(ODDS_URL));
  if (!Array.isArray(raw)) throw new Error('gamma: expected array');
  type Ranked = { market: OddsMarket; tier: number; farOut: boolean };
  const ranked: Ranked[] = [];
  for (const entry of raw) {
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
    const events = Array.isArray(m.events) ? m.events : [];
    const event =
      events.length > 0 && typeof events[0] === 'object' && events[0] !== null
        ? (events[0] as Record<string, unknown>)
        : null;
    const eventTitle = typeof event?.title === 'string' ? event.title : '';
    const { category, penalized } = classifyOdds(
      `${question} ${eventTitle}`,
      event,
    );
    const endDate = typeof m.endDate === 'string' ? m.endDate : null;
    const endMs = endDate ? Date.parse(endDate) : NaN;
    const farOut =
      Number.isFinite(endMs) && endMs - Date.now() > 365 * 86_400_000;
    const longshot = bestPrice * 100 > 98.5;
    const tier = penalized || longshot ? 2 : category !== 'other' ? 0 : 1;
    ranked.push({
      tier,
      farOut,
      market: {
        question,
        slug,
        outcome: outcomes[best],
        probabilityPct: bestPrice * 100,
        volume24hUsd: Number.isFinite(volume24h) ? volume24h : 0,
        category,
        change24hPp: leadingChangePp(m.oneDayPriceChange, best, outcomes.length),
        change7dPp: leadingChangePp(m.oneWeekPriceChange, best, outcomes.length),
        endDate,
      },
    });
  }
  if (ranked.length === 0) throw new Error('gamma: no valid markets');
  const favored = ranked.filter((r) => r.tier === 0).length;
  const ordered =
    favored >= 3
      ? [...ranked].sort(
          (a, b) =>
            a.tier - b.tier ||
            Number(a.farOut) - Number(b.farOut) ||
            b.market.volume24hUsd - a.market.volume24hUsd,
        )
      : ranked; // already volume-ordered from Gamma
  return {
    asOf: new Date().toISOString(),
    markets: ordered.slice(0, ODDS_SHOWN).map((r) => r.market),
  };
}

const cachedOdds = unstable_cache(fetchOdds, ['cave-odds-v2'], {
  revalidate: ODDS_TTL_S,
});

export async function getOdds(): Promise<FeedResult<OddsMarket[]>> {
  try {
    const { asOf, markets } = await cachedOdds();
    return {
      status: statusFor(asOf, ODDS_TTL_S),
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
  /** Primary wire, hard-capped (NEWS_SHOWN) so NOW never scrolls forever. */
  items: NewsItem[];
  /** Next items behind the overflow drawer (capped, text-only). */
  overflowItems: NewsItem[];
  /** Total items beyond the primary cap (drawer shows a subset). */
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
const NEWS_SHOWN = 8;
/** Hazard and wire rows the public instrument shows. A pin freezes this cut. */
export const HOUSE_LIST_CAP = 5;
const NEWS_OVERFLOW_SHOWN = 24;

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
      overflowItems: deduped.slice(NEWS_SHOWN, NEWS_SHOWN + NEWS_OVERFLOW_SHOWN),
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
      status: statusFor(asOf, NEWS_TTL_S),
      source: 'BBC · NPR · Al Jazeera RSS',
      asOf,
      data: news,
    };
  } catch {
    return offline('BBC · NPR · Al Jazeera RSS', {
      items: [],
      overflowItems: [],
      overflow: 0,
      failedSources: NEWS_FEEDS.map((f) => f.source),
    });
  }
}

/* ---------------- MARKETS · Coinbase + Treasury + FRED ----------------
 * getMarkets() keeps its original shape (FeedResult<SpotQuote[]>) with
 * SpotQuote extended additively. getMarketsFull() adds the Treasury
 * curve and FRED daily series, each section with its own provenance so
 * a FRED outage never blanks live crypto (and vice versa).
 * Coinbase Exchange /stats gives the 24h-ago open → change24hPct is
 * computed from fetched open/last and labeled computed in the UI.
 * /candles?granularity=3600 gives real hourly closes for sparklines.
 * Treasury yield.xml is the current month's daily par curve; the
 * tenor series therefore reset monthly (changeBp null on day one).
 * FRED fredgraph.csv needs no key; values lag several days — obsDate
 * is carried on every quote. PAXG is a tokenized-gold proxy, not spot
 * XAU, and is labeled as such wherever shown.
 */

export interface SpotQuote {
  pair: string;
  /** Display label, e.g. "BTC", "PAXG (gold proxy)". */
  label: string;
  priceUsd: number;
  /** Computed: (last − 24h-ago open) / open × 100, null if stats failed. */
  change24hPct: number | null;
  high24hUsd: number | null;
  low24hUsd: number | null;
  /** Real hourly closes, oldest→newest, ≤24 points; [] if candles failed. */
  sparkline: number[];
}

const SPOT_PAIRS: { pair: string; label: string }[] = [
  { pair: 'BTC-USD', label: 'BTC' },
  { pair: 'ETH-USD', label: 'ETH' },
  { pair: 'PAXG-USD', label: 'PAXG (gold proxy)' },
];
const MARKETS_TTL_S = 60;

async function fetchSpot(pair: string, label: string): Promise<SpotQuote> {
  const [spotR, statsR, candlesR] = await Promise.allSettled([
    fetchText(`https://api.coinbase.com/v2/prices/${pair}/spot`),
    fetchText(`https://api.exchange.coinbase.com/products/${pair}/stats`),
    fetchText(
      `https://api.exchange.coinbase.com/products/${pair}/candles?granularity=3600`,
    ),
  ]);
  if (spotR.status !== 'fulfilled') throw new Error(`coinbase spot ${pair}`);
  const amount = Number(
    (JSON.parse(spotR.value) as { data?: { amount?: unknown } })?.data?.amount,
  );
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error(`coinbase: bad amount for ${pair}`);
  }
  let change24hPct: number | null = null;
  let high24hUsd: number | null = null;
  let low24hUsd: number | null = null;
  if (statsR.status === 'fulfilled') {
    try {
      const s = JSON.parse(statsR.value) as Record<string, unknown>;
      const open = numOrNull(s.open);
      const last = numOrNull(s.last);
      high24hUsd = numOrNull(s.high);
      low24hUsd = numOrNull(s.low);
      if (open !== null && last !== null && open > 0) {
        change24hPct = ((last - open) / open) * 100;
      }
    } catch {
      /* stats optional; spot still stands */
    }
  }
  let sparkline: number[] = [];
  if (candlesR.status === 'fulfilled') {
    try {
      const rows: unknown = JSON.parse(candlesR.value);
      if (Array.isArray(rows)) {
        // Row: [time, low, high, open, close, volume], newest first.
        sparkline = rows
          .slice(0, 24)
          .map((r) => (Array.isArray(r) ? numOrNull(r[4]) : null))
          .filter((n): n is number => n !== null && n > 0)
          .reverse();
      }
    } catch {
      sparkline = [];
    }
  }
  return { pair, label, priceUsd: amount, change24hPct, high24hUsd, low24hUsd, sparkline };
}

async function fetchMarkets(): Promise<{ asOf: string; quotes: SpotQuote[] }> {
  const results = await Promise.allSettled(
    SPOT_PAIRS.map((p) => fetchSpot(p.pair, p.label)),
  );
  const quotes = results
    .filter(
      (r): r is PromiseFulfilledResult<SpotQuote> => r.status === 'fulfilled',
    )
    .map((r) => r.value);
  if (quotes.length === 0) throw new Error('coinbase: all quotes failed');
  return { asOf: new Date().toISOString(), quotes };
}

const cachedMarkets = unstable_cache(fetchMarkets, ['cave-markets-v2'], {
  revalidate: MARKETS_TTL_S,
});

export async function getMarkets(): Promise<FeedResult<SpotQuote[]>> {
  try {
    const { asOf, quotes } = await cachedMarkets();
    return {
      status: statusFor(asOf, MARKETS_TTL_S),
      source: 'Coinbase spot',
      asOf,
      data: quotes,
    };
  } catch {
    return offline('Coinbase spot', []);
  }
}

/* ---- Treasury daily par yield curve ---- */

export interface YieldTenor {
  label: string; // '3M' | '2Y' | '5Y' | '10Y' | '30Y'
  ratePct: number;
  /** Day-over-day change in bp vs prior row; null if no prior row. */
  changeBp: number | null;
  /** Real daily series this month, oldest→newest (sparkline-ready). */
  series: number[];
}

export interface YieldCurve {
  /** Observation date of the latest row, YYYY-MM-DD. */
  obsDate: string;
  priorDate: string | null;
  tenors: YieldTenor[];
  /** Computed from fetched 10Y − 2Y, in bp. */
  spread2s10sBp: number;
  /** Computed day-over-day change of 2s10s, bp; null if no prior row. */
  spread2s10sChangeBp: number | null;
}

const TREASURY_YIELD_URL =
  'https://home.treasury.gov/sites/default/files/interest-rates/yield.xml';
const YIELDS_TTL_S = 3600;
const TENORS: { label: string; tag: string }[] = [
  { label: '3M', tag: 'BC_3MONTH' },
  { label: '2Y', tag: 'BC_2YEAR' },
  { label: '5Y', tag: 'BC_5YEAR' },
  { label: '10Y', tag: 'BC_10YEAR' },
  { label: '30Y', tag: 'BC_30YEAR' },
];

function xmlTag(block: string, tag: string): string | null {
  const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  return m ? m[1].trim() : null;
}

async function fetchYields(): Promise<{ asOf: string; curve: YieldCurve }> {
  const xml = await fetchText(TREASURY_YIELD_URL);
  const blocks = xml.match(/<G_NEW_DATE>[\s\S]*?<\/G_NEW_DATE>/g) ?? [];
  type Row = { date: string; rates: Map<string, number> };
  const rows: Row[] = [];
  for (const block of blocks) {
    const rawDate = xmlTag(block, 'NEW_DATE'); // MM-DD-YYYY
    const dm = rawDate?.match(/^(\d{2})-(\d{2})-(\d{4})$/);
    if (!dm) continue;
    const rates = new Map<string, number>();
    for (const t of TENORS) {
      const v = numOrNull(xmlTag(block, t.tag));
      if (v !== null && v > 0) rates.set(t.label, v);
    }
    if (rates.has('2Y') && rates.has('10Y')) {
      rows.push({ date: `${dm[3]}-${dm[1]}-${dm[2]}`, rates });
    }
  }
  if (rows.length === 0) throw new Error('treasury: no yield rows');
  rows.sort((a, b) => a.date.localeCompare(b.date));
  const latest = rows[rows.length - 1];
  const prior = rows.length > 1 ? rows[rows.length - 2] : null;
  const tenors: YieldTenor[] = [];
  for (const t of TENORS) {
    const rate = latest.rates.get(t.label);
    if (rate === undefined) continue;
    const priorRate = prior?.rates.get(t.label);
    tenors.push({
      label: t.label,
      ratePct: rate,
      changeBp:
        priorRate !== undefined ? Math.round((rate - priorRate) * 100) : null,
      series: rows
        .map((r) => r.rates.get(t.label))
        .filter((n): n is number => n !== undefined),
    });
  }
  const spread = (r: Row) =>
    Math.round(((r.rates.get('10Y') ?? 0) - (r.rates.get('2Y') ?? 0)) * 100);
  return {
    asOf: new Date().toISOString(),
    curve: {
      obsDate: latest.date,
      priorDate: prior?.date ?? null,
      tenors,
      spread2s10sBp: spread(latest),
      spread2s10sChangeBp: prior ? spread(latest) - spread(prior) : null,
    },
  };
}

const cachedYields = unstable_cache(fetchYields, ['cave-yields'], {
  revalidate: YIELDS_TTL_S,
});

export async function getYields(): Promise<FeedResult<YieldCurve | null>> {
  try {
    const { asOf, curve } = await cachedYields();
    return {
      status: statusFor(asOf, YIELDS_TTL_S),
      source: `US Treasury par curve · obs ${curve.obsDate}`,
      asOf,
      data: curve,
    };
  } catch {
    return offline('US Treasury par curve', null);
  }
}

/* ---- FRED daily series (Brent / WTI / VIX) ---- */

export interface FredQuote {
  id: string;
  label: string;
  unit: string;
  value: number;
  /** Observation date, YYYY-MM-DD (lags fetch date by days). */
  obsDate: string;
  /** Change vs prior observation, same unit; null if only one obs. */
  change: number | null;
  changePct: number | null;
  /** Real recent observations, oldest→newest (sparkline-ready). */
  series: { date: string; value: number }[];
}

const FRED_SERIES: { id: string; label: string; unit: string }[] = [
  { id: 'DCOILBRENTEU', label: 'BRENT', unit: '$/bbl' },
  { id: 'DCOILWTICO', label: 'WTI', unit: '$/bbl' },
  { id: 'VIXCLS', label: 'VIX', unit: 'index' },
];
const FRED_TTL_S = 21600; // 6h: daily data, and FRED throttles bursts

async function fetchFredOne(
  id: string,
  label: string,
  unit: string,
): Promise<FredQuote> {
  const since = new Date(Date.now() - 60 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  // FRED's CSV endpoint is slow and throttles bursts (clean 200s, then
  // timeouts after ~10 rapid hits on 2026-12-27); 8s cap + 6h TTL.
  // Coordinator: do not block first paint on this leg.
  const csv = await fetchText(
    `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${since}`,
    {},
    8_000,
  );
  const series: { date: string; value: number }[] = [];
  for (const line of csv.split('\n').slice(1)) {
    const [date, raw] = line.trim().split(',');
    const value = numOrNull(raw);
    if (/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') && value !== null) {
      series.push({ date, value });
    }
  }
  if (series.length === 0) throw new Error(`fred: no obs for ${id}`);
  const latest = series[series.length - 1];
  const prior = series.length > 1 ? series[series.length - 2] : null;
  return {
    id,
    label,
    unit,
    value: latest.value,
    obsDate: latest.date,
    change: prior ? latest.value - prior.value : null,
    changePct:
      prior && prior.value !== 0
        ? ((latest.value - prior.value) / prior.value) * 100
        : null,
    series: series.slice(-21),
  };
}

async function fetchFred(): Promise<{
  asOf: string;
  quotes: FredQuote[];
  failed: string[];
}> {
  const results = await Promise.allSettled(
    FRED_SERIES.map((s) => fetchFredOne(s.id, s.label, s.unit)),
  );
  const quotes: FredQuote[] = [];
  const failed: string[] = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') quotes.push(r.value);
    else failed.push(FRED_SERIES[i].label);
  });
  if (quotes.length === 0) throw new Error('fred: all series failed');
  return { asOf: new Date().toISOString(), quotes, failed };
}

const cachedFred = unstable_cache(fetchFred, ['cave-fred'], {
  revalidate: FRED_TTL_S,
});

export interface FredData {
  quotes: FredQuote[];
  failedSources: string[];
}

export async function getFred(): Promise<FeedResult<FredData>> {
  try {
    const { asOf, quotes, failed } = await cachedFred();
    return {
      status: statusFor(asOf, FRED_TTL_S),
      source: 'FRED (St. Louis Fed) daily',
      asOf,
      data: { quotes, failedSources: failed },
    };
  } catch {
    return offline('FRED (St. Louis Fed) daily', {
      quotes: [],
      failedSources: FRED_SERIES.map((s) => s.label),
    });
  }
}

/** Full markets bundle; each section keeps independent provenance. */
export interface MarketsData {
  quotes: FeedResult<SpotQuote[]>;
  yields: FeedResult<YieldCurve | null>;
  fred: FeedResult<FredData>;
  /** Honest gaps, e.g. spot gold has no verified no-key source. */
  notes: string[];
}

export async function getMarketsFull(): Promise<MarketsData> {
  const [quotes, yields, fred] = await Promise.all([
    getMarkets(),
    getYields(),
    getFred(),
  ]);
  return {
    quotes,
    yields,
    fred,
    notes: [
      'Spot gold (XAU): no verified no-key source 2026-12-27; PAXG tokenized-gold proxy shown instead.',
      'Brent/WTI/VIX are FRED daily closes and lag several days; obsDate shown per value.',
    ],
  };
}

/* ---------------- RESILIENCE · USGS quakes + NWS alerts ----------------
 * Sources (verified 2026-12-27): USGS significant_week + 4.5_day
 * GeoJSON (significant_week was legitimately empty that day — empty is
 * data, not failure), NWS api.weather.gov active alerts for Utah
 * (area=UT, all severities) and national Severe/Extreme
 * (message_type=alert; the API rejects a `limit` param with 400).
 * NWS requires an identifying User-Agent. Per-source failure isolation:
 * a dead source is named in failedSources; only if every source fails
 * does the result go OFFLINE. Ranking: Utah alerts first, then Extreme,
 * then quakes by magnitude, then Severe, each newest/highest first —
 * deterministic, no invented threat score.
 */

export interface ResilienceItem {
  id: string;
  kind: 'quake' | 'alert';
  source: string; // 'USGS' | 'NWS Utah' | 'NWS national'
  title: string;
  /** e.g. 'M5.8', 'Severe · Immediate', 'Moderate'. */
  severityLabel: string;
  magnitude: number | null;
  /** Place (quake) or areaDesc (alert). */
  place: string;
  /** ISO event/alert time. */
  time: string;
  link: string;
  lat: number | null;
  lon: number | null;
  scope: 'Utah' | 'National' | 'Global';
}

export interface ResilienceData {
  items: ResilienceItem[];
  failedSources: string[];
  counts: { quakes: number; utahAlerts: number; nationalSevere: number };
}

const RESILIENCE_TTL_S = 300;
const RESILIENCE_SHOWN = 8;
const MAP_SHOWN = 14;
const NWS_HEADERS = {
  'user-agent': 'CaveTerminal/0.1 (ehren@nephelisindustries.com)',
  accept: 'application/geo+json',
};

type GeoFeature = {
  id?: unknown;
  properties?: Record<string, unknown>;
  geometry?: { type?: unknown; coordinates?: unknown } | null;
};

function featuresOf(raw: unknown): GeoFeature[] {
  const feats = (raw as { features?: unknown })?.features;
  if (!Array.isArray(feats)) throw new Error('geojson: no features array');
  return feats as GeoFeature[];
}

async function fetchQuakes(): Promise<ResilienceItem[]> {
  const urls = [
    'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_week.geojson',
    'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson',
  ];
  const results = await Promise.allSettled(urls.map((u) => fetchText(u)));
  const byId = new Map<string, ResilienceItem>();
  let anyOk = false;
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    anyOk = true;
    for (const f of featuresOf(JSON.parse(r.value))) {
      const p = f.properties ?? {};
      const mag = numOrNull(p.mag);
      const timeMs = numOrNull(p.time);
      const id = typeof f.id === 'string' ? f.id : null;
      if (!id || mag === null || timeMs === null || byId.has(id)) continue;
      const coords = Array.isArray(f.geometry?.coordinates)
        ? (f.geometry.coordinates as unknown[])
        : [];
      byId.set(id, {
        id: `usgs-${id}`,
        kind: 'quake',
        source: 'USGS',
        title:
          typeof p.title === 'string'
            ? p.title
            : `M${mag.toFixed(1)} earthquake`,
        severityLabel: `M${mag.toFixed(1)}${p.tsunami === 1 ? ' · TSUNAMI' : ''}`,
        magnitude: mag,
        place: typeof p.place === 'string' ? p.place : '—',
        time: new Date(timeMs).toISOString(),
        link:
          typeof p.url === 'string'
            ? p.url
            : 'https://earthquake.usgs.gov/earthquakes/map/',
        lat: numOrNull(coords[1]),
        lon: numOrNull(coords[0]),
        scope: 'Global',
      });
    }
  }
  if (!anyOk) throw new Error('usgs: both feeds failed');
  return [...byId.values()].sort(
    (a, b) => (b.magnitude ?? 0) - (a.magnitude ?? 0),
  );
}

/** Centroid of first polygon ring, for map region bucketing only. */
function alertCentroid(f: GeoFeature): { lat: number; lon: number } | null {
  const g = f.geometry;
  if (!g || !Array.isArray(g.coordinates)) return null;
  // Polygon: [ring[point[lon,lat]]]; MultiPolygon nests one deeper.
  let ring: unknown = g.coordinates[0];
  if (g.type === 'MultiPolygon' && Array.isArray(ring)) ring = ring[0];
  if (!Array.isArray(ring) || ring.length === 0) return null;
  let lat = 0;
  let lon = 0;
  let n = 0;
  for (const pt of ring) {
    if (Array.isArray(pt)) {
      const lo = numOrNull(pt[0]);
      const la = numOrNull(pt[1]);
      if (lo !== null && la !== null) {
        lon += lo;
        lat += la;
        n++;
      }
    }
  }
  return n > 0 ? { lat: lat / n, lon: lon / n } : null;
}

async function fetchAlerts(
  url: string,
  source: string,
  scope: 'Utah' | 'National',
): Promise<ResilienceItem[]> {
  const raw: unknown = JSON.parse(await fetchText(url, NWS_HEADERS));
  const items: ResilienceItem[] = [];
  for (const f of featuresOf(raw)) {
    const p = f.properties ?? {};
    const event = typeof p.event === 'string' ? p.event : null;
    const sent = typeof p.sent === 'string' ? p.sent : null;
    if (!event || !sent || !Number.isFinite(Date.parse(sent))) continue;
    const severity = typeof p.severity === 'string' ? p.severity : 'Unknown';
    const urgency = typeof p.urgency === 'string' ? p.urgency : null;
    const centroid = alertCentroid(f);
    items.push({
      id: typeof f.id === 'string' ? f.id : `${source}-${event}-${sent}`,
      kind: 'alert',
      source,
      title: event,
      severityLabel: urgency ? `${severity} · ${urgency}` : severity,
      magnitude: null,
      place: typeof p.areaDesc === 'string' ? p.areaDesc : '—',
      time: new Date(sent).toISOString(),
      link:
        typeof f.id === 'string' && f.id.startsWith('https://')
          ? f.id
          : 'https://www.weather.gov/',
      lat: centroid?.lat ?? null,
      lon: centroid?.lon ?? null,
      scope,
    });
  }
  const sevRank = (s: string) =>
    s.startsWith('Extreme') ? 0 : s.startsWith('Severe') ? 1 : 2;
  return items.sort(
    (a, b) =>
      sevRank(a.severityLabel) - sevRank(b.severityLabel) ||
      b.time.localeCompare(a.time),
  );
}

async function fetchResilience(): Promise<{
  asOf: string;
  data: ResilienceData;
}> {
  const [quakesR, utahR, nationalR] = await Promise.allSettled([
    fetchQuakes(),
    fetchAlerts(
      'https://api.weather.gov/alerts/active?area=UT',
      'NWS Utah',
      'Utah',
    ),
    fetchAlerts(
      'https://api.weather.gov/alerts/active?status=actual&message_type=alert&severity=Extreme,Severe',
      'NWS national',
      'National',
    ),
  ]);
  const failedSources: string[] = [];
  const quakes = quakesR.status === 'fulfilled' ? quakesR.value : [];
  const utah = utahR.status === 'fulfilled' ? utahR.value : [];
  const national = nationalR.status === 'fulfilled' ? nationalR.value : [];
  if (quakesR.status !== 'fulfilled') failedSources.push('USGS');
  if (utahR.status !== 'fulfilled') failedSources.push('NWS Utah');
  if (nationalR.status !== 'fulfilled') failedSources.push('NWS national');
  if (failedSources.length === 3) throw new Error('resilience: all failed');
  const seen = new Set<string>();
  const merged: ResilienceItem[] = [];
  // Utah first (home), then Extreme national, top quakes, rest severe.
  const extreme = national.filter((i) =>
    i.severityLabel.startsWith('Extreme'),
  );
  const severe = national.filter(
    (i) => !i.severityLabel.startsWith('Extreme'),
  );
  for (const item of [...utah, ...extreme, ...quakes, ...severe]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  return {
    asOf: new Date().toISOString(),
    data: {
      items: merged.slice(0, MAP_SHOWN),
      failedSources,
      counts: {
        quakes: quakes.length,
        utahAlerts: utah.length,
        nationalSevere: national.length,
      },
    },
  };
}

const cachedResilience = unstable_cache(fetchResilience, ['cave-resilience'], {
  revalidate: RESILIENCE_TTL_S,
});

const RESILIENCE_SOURCE = 'USGS · NWS Utah · NWS Severe/Extreme';

export async function getResilience(): Promise<FeedResult<ResilienceData>> {
  try {
    const { asOf, data } = await cachedResilience();
    return {
      status: statusFor(asOf, RESILIENCE_TTL_S),
      source: RESILIENCE_SOURCE,
      asOf,
      data: { ...data, items: data.items.slice(0, RESILIENCE_SHOWN) },
    };
  } catch {
    return offline(RESILIENCE_SOURCE, {
      items: [],
      failedSources: ['USGS', 'NWS Utah', 'NWS national'],
      counts: { quakes: 0, utahAlerts: 0, nationalSevere: 0 },
    });
  }
}

/* ---------------- SPACE WEATHER · NOAA SWPC ----------------
 * Public, no key. Scales index "0" is the current R/S/G condition.
 * Index "1" is the next forecast and is labeled as a forecast.
 * Planetary K is the last row of the 1-minute file. Alerts are optional:
 * a dead alert file does not blank the scales. No imagery.
 * Verified 2026-12-31.
 */

export interface SpaceWeatherData {
  radio: number | null;
  solar: number | null;
  geomagnetic: number | null;
  radioText: string | null;
  solarText: string | null;
  geomagneticText: string | null;
  /** Next forecast geomagnetic scale, when NOAA published one. */
  forecastGeomagnetic: number | null;
  forecastText: string | null;
  forecastDate: string | null;
  kp: number | null;
  /** ISO time of the K row. */
  kpTime: string | null;
  alertCode: string | null;
  /** ISO issue time when the NOAA stamp parsed. */
  alertIssued: string | null;
  alertLine: string | null;
}

const SWPC_TTL_S = 300;
const SWPC_SOURCE = 'NOAA SWPC';

function scaleNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function noaaIso(stamp: string): string | null {
  const m = stamp.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (!m) return null;
  const iso = `${m[1]}T${m[2]}Z`;
  return Number.isFinite(Date.parse(iso)) ? iso : null;
}

function alertSubject(message: string): string | null {
  const lines = message
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const hit = lines.find(
    (l) =>
      /WARNING|ALERT|WATCH|SUMMARY|EXTENDED/i.test(l) &&
      !l.startsWith('Space Weather Message'),
  );
  const line = hit ?? lines[0];
  return line ? line.slice(0, 160) : null;
}

async function fetchSpaceWeather(): Promise<{ asOf: string; data: SpaceWeatherData }> {
  const [scalesR, kpR, alertsR] = await Promise.allSettled([
    fetchText('https://services.swpc.noaa.gov/products/noaa-scales.json'),
    fetchText('https://services.swpc.noaa.gov/json/planetary_k_index_1m.json'),
    fetchText('https://services.swpc.noaa.gov/products/alerts.json'),
  ]);
  if (scalesR.status !== 'fulfilled' && kpR.status !== 'fulfilled') {
    throw new Error('swpc: scales and k failed');
  }
  const data: SpaceWeatherData = {
    radio: null,
    solar: null,
    geomagnetic: null,
    radioText: null,
    solarText: null,
    geomagneticText: null,
    forecastGeomagnetic: null,
    forecastText: null,
    forecastDate: null,
    kp: null,
    kpTime: null,
    alertCode: null,
    alertIssued: null,
    alertLine: null,
  };
  if (scalesR.status === 'fulfilled') {
    const raw = JSON.parse(scalesR.value) as Record<string, unknown>;
    const now = raw['0'] as { R?: Record<string, unknown>; S?: Record<string, unknown>; G?: Record<string, unknown> } | undefined;
    const next = raw['1'] as { DateStamp?: unknown; G?: Record<string, unknown> } | undefined;
    if (!now) throw new Error('swpc: no current scale');
    data.radio = scaleNum(now.R?.Scale);
    data.solar = scaleNum(now.S?.Scale);
    data.geomagnetic = scaleNum(now.G?.Scale);
    data.radioText = typeof now.R?.Text === 'string' ? now.R.Text : null;
    data.solarText = typeof now.S?.Text === 'string' ? now.S.Text : null;
    data.geomagneticText = typeof now.G?.Text === 'string' ? now.G.Text : null;
    data.forecastGeomagnetic = scaleNum(next?.G?.Scale);
    data.forecastText = typeof next?.G?.Text === 'string' ? next.G.Text : null;
    data.forecastDate = typeof next?.DateStamp === 'string' ? next.DateStamp : null;
  }
  if (kpR.status === 'fulfilled') {
    const rows = JSON.parse(kpR.value) as unknown;
    if (!Array.isArray(rows) || rows.length === 0) throw new Error('swpc: empty k');
    const last = rows[rows.length - 1] as { kp_index?: unknown; time_tag?: unknown };
    data.kp = scaleNum(last.kp_index);
    data.kpTime = typeof last.time_tag === 'string' ? noaaIso(last.time_tag) ?? last.time_tag : null;
  }
  if (alertsR.status === 'fulfilled') {
    const alerts = JSON.parse(alertsR.value) as unknown;
    if (Array.isArray(alerts) && alerts.length > 0) {
      const last = alerts[alerts.length - 1] as {
        product_id?: unknown;
        issue_datetime?: unknown;
        message?: unknown;
      };
      data.alertCode = typeof last.product_id === 'string' ? last.product_id : null;
      data.alertIssued = typeof last.issue_datetime === 'string' ? noaaIso(last.issue_datetime) : null;
      data.alertLine = typeof last.message === 'string' ? alertSubject(last.message) : null;
    }
  }
  return { asOf: new Date().toISOString(), data };
}

const cachedSpaceWeather = unstable_cache(fetchSpaceWeather, ['cave-swpc'], {
  revalidate: SWPC_TTL_S,
});

export async function getSpaceWeather(): Promise<FeedResult<SpaceWeatherData>> {
  try {
    const { asOf, data } = await cachedSpaceWeather();
    return { status: statusFor(asOf, SWPC_TTL_S), source: SWPC_SOURCE, asOf, data };
  } catch {
    return offline(SWPC_SOURCE, {
      radio: null,
      solar: null,
      geomagnetic: null,
      radioText: null,
      solarText: null,
      geomagneticText: null,
      forecastGeomagnetic: null,
      forecastText: null,
      forecastDate: null,
      kp: null,
      kpTime: null,
      alertCode: null,
      alertIssued: null,
      alertLine: null,
    });
  }
}

/** Same fetch as getResilience, wider cap for the map panel. */
export async function getMapEvents(): Promise<FeedResult<ResilienceData>> {
  try {
    const { asOf, data } = await cachedResilience();
    return { status: statusFor(asOf, RESILIENCE_TTL_S), source: RESILIENCE_SOURCE, asOf, data };
  } catch {
    return offline(RESILIENCE_SOURCE, {
      items: [],
      failedSources: ['USGS', 'NWS Utah', 'NWS national'],
      counts: { quakes: 0, utahAlerts: 0, nationalSevere: 0 },
    });
  }
}

/* ---------------- DIVERGENCES · MODEL, derived from live inputs only ----
 * computeDivergences is pure: it only restates relationships between
 * fetched values, showing method + inputs per row. No scores, no
 * thresholds presented as signals beyond plain shape labels (inverted /
 * flat / normal for 2s10s, defined inline). Missing inputs produce an
 * explicit reason, never a fabricated row. Status is MODEL when at
 * least one row derives from non-OFFLINE inputs; OFFLINE otherwise.
 */

export interface Divergence {
  id: string;
  title: string;
  detail: string;
  /** How this was derived, in one line (formula). */
  method: string;
  /** Observation window the inputs cover (e.g. "24h", "daily obs"). */
  window: string;
  /** Stable source identifiers for the inputs (never a live print). */
  sourceIds: string[];
  /** The exact fetched values used, with source/obs dates. */
  inputs: string[];
}

export interface DivergencesData {
  items: Divergence[];
  /** Why rows are absent (missing/offline inputs). */
  reasons: string[];
}

export interface DivergenceInputs {
  odds?: FeedResult<OddsMarket[]> | null;
  news?: FeedResult<NewsData> | null;
  markets?: MarketsData | null;
  resilience?: FeedResult<ResilienceData> | null;
}

const TOPIC_WORDS = [
  'iran', 'israel', 'ukraine', 'russia', 'china', 'taiwan', 'cuba',
  'venezuela', 'oil', 'opec', 'fed', 'inflation', 'tariff', 'trump',
  'election', 'ceasefire', 'nuclear', 'bitcoin', 'recession', 'shutdown',
];

export function computeDivergences(
  inputs: DivergenceInputs,
): DivergencesData {
  const items: Divergence[] = [];
  const reasons: string[] = [];
  const curve =
    inputs.markets && inputs.markets.yields.status !== 'OFFLINE'
      ? inputs.markets.yields.data
      : null;
  const fred =
    inputs.markets && inputs.markets.fred.status !== 'OFFLINE'
      ? inputs.markets.fred.data.quotes
      : [];
  const quotes =
    inputs.markets && inputs.markets.quotes.status !== 'OFFLINE'
      ? inputs.markets.quotes.data
      : [];
  const odds =
    inputs.odds && inputs.odds.status !== 'OFFLINE' ? inputs.odds.data : [];
  const news =
    inputs.news && inputs.news.status !== 'OFFLINE'
      ? inputs.news.data.items
      : [];

  if (curve) {
    const bp = curve.spread2s10sBp;
    const shape = bp < 0 ? 'INVERTED' : bp <= 50 ? 'FLAT' : 'NORMAL';
    const y10 = curve.tenors.find((t) => t.label === '10Y');
    const y2 = curve.tenors.find((t) => t.label === '2Y');
    items.push({
      id: 'curve-2s10s',
      title: `2s10s ${bp >= 0 ? '+' : ''}${bp}bp · ${shape}`,
      detail:
        curve.spread2s10sChangeBp !== null
          ? `${curve.spread2s10sChangeBp >= 0 ? '+' : ''}${curve.spread2s10sChangeBp}bp vs ${curve.priorDate}`
          : 'no prior row this month for day change',
      method: '10Y − 2Y; shape: <0 inverted, 0–50 flat, >50 normal',
      window: 'daily obs',
      sourceIds: ['treasury:par-curve'],
      inputs: [
        `2Y ${y2?.ratePct.toFixed(2)}% · 10Y ${y10?.ratePct.toFixed(2)}% · obs ${curve.obsDate} (US Treasury)`,
      ],
    });
  } else {
    reasons.push('yield curve OFFLINE — no 2s10s row');
  }

  const brent = fred.find((q) => q.label === 'BRENT');
  const wti = fred.find((q) => q.label === 'WTI');
  if (brent && wti) {
    items.push({
      id: 'brent-wti',
      title: `Brent−WTI $${(brent.value - wti.value).toFixed(2)}`,
      detail: `Brent $${brent.value.toFixed(2)} · WTI $${wti.value.toFixed(2)}`,
      method: 'BRENT − WTI daily closes',
      window: 'daily obs',
      sourceIds: ['fred:DCOILBRENTEU', 'fred:DCOILWTICO'],
      inputs: [
        `Brent obs ${brent.obsDate} · WTI obs ${wti.obsDate} (FRED)`,
      ],
    });
  } else {
    reasons.push('Brent/WTI incomplete — no spread row');
  }

  const vix = fred.find((q) => q.label === 'VIX');
  const y10 = curve?.tenors.find((t) => t.label === '10Y');
  if (vix && y10 && vix.change !== null && y10.changeBp !== null) {
    const oppose =
      (vix.change > 0 && y10.changeBp < 0) ||
      (vix.change < 0 && y10.changeBp > 0);
    items.push({
      id: 'vix-vs-10y',
      title: oppose
        ? 'VIX and 10Y moved opposite directions'
        : 'VIX and 10Y moved same direction',
      detail: `VIX ${vix.value.toFixed(2)} (${vix.change >= 0 ? '+' : ''}${vix.change.toFixed(2)}) · 10Y ${y10.changeBp >= 0 ? '+' : ''}${y10.changeBp}bp`,
      method: 'sign(ΔVIX) vs sign(Δ10Y); obs dates may differ, shown in inputs',
      window: 'latest day change',
      sourceIds: ['fred:VIXCLS', 'treasury:par-curve'],
      inputs: [
        `VIX obs ${vix.obsDate} (FRED) · 10Y obs ${curve?.obsDate} (Treasury)`,
      ],
    });
  } else {
    reasons.push('VIX or 10Y day change missing — no vol/rates row');
  }

  const btc = quotes.find((q) => q.pair === 'BTC-USD');
  const eth = quotes.find((q) => q.pair === 'ETH-USD');
  if (btc?.change24hPct != null && eth?.change24hPct != null) {
    const diff = btc.change24hPct - eth.change24hPct;
    items.push({
      id: 'btc-eth-24h',
      title: `BTC−ETH 24h ${diff >= 0 ? '+' : ''}${diff.toFixed(2)}pp`,
      detail: `BTC ${btc.change24hPct >= 0 ? '+' : ''}${btc.change24hPct.toFixed(2)}% · ETH ${eth.change24hPct >= 0 ? '+' : ''}${eth.change24hPct.toFixed(2)}%`,
      method: 'BTC 24h % − ETH 24h % (open→last per pair)',
      window: '24h',
      sourceIds: ['coinbase:BTC-USD', 'coinbase:ETH-USD'],
      inputs: [`BTC $${btc.priceUsd.toLocaleString('en-US')} · ETH $${eth.priceUsd.toLocaleString('en-US')} (Coinbase)`],
    });
  } else {
    reasons.push('BTC/ETH 24h change missing — no relative row');
  }

  const mover = odds
    .filter((m) => m.change24hPp !== null)
    .sort(
      (a, b) => Math.abs(b.change24hPp ?? 0) - Math.abs(a.change24hPp ?? 0),
    )[0];
  if (mover && Math.abs(mover.change24hPp ?? 0) >= 2) {
    items.push({
      id: 'odds-mover',
      title: `Odds mover ${mover.change24hPp !== null && mover.change24hPp >= 0 ? '+' : ''}${mover.change24hPp?.toFixed(1)}pp/24h`,
      detail: `${mover.question} — ${mover.outcome} ${mover.probabilityPct.toFixed(1)}%`,
      method: 'max |oneDayPriceChange| among shown markets (≥2pp to surface)',
      window: '24h',
      sourceIds: ['polymarket:gamma'],
      inputs: [`vol24h $${Math.round(mover.volume24hUsd).toLocaleString('en-US')} (Polymarket Gamma)`],
    });
  } else if (odds.length === 0) {
    reasons.push('odds OFFLINE — no mover/overlap rows');
  }

  if (odds.length > 0 && news.length > 0) {
    for (const topic of TOPIC_WORDS) {
      const oddsHit = odds.find((m) =>
        m.question.toLowerCase().includes(topic),
      );
      const newsCount = news.filter((n) =>
        n.title.toLowerCase().includes(topic),
      ).length;
      if (
        oddsHit &&
        newsCount === 0 &&
        Math.abs(oddsHit.change24hPp ?? 0) >= 5
      ) {
        items.push({
          id: `overlap-${topic}`,
          title: `"${topic}" moving in odds, absent from headlines`,
          detail: `${oddsHit.question} — ${oddsHit.change24hPp?.toFixed(1)}pp/24h, 0/${news.length} headlines mention it`,
          method: 'keyword count: shown odds questions vs shown news titles',
          window: 'current shown sets',
          sourceIds: ['polymarket:gamma', 'rss:bbc/npr/aljazeera'],
          inputs: ['Polymarket Gamma shown set · BBC/NPR/Al Jazeera shown set'],
        });
      } else if (!oddsHit && newsCount >= 3) {
        items.push({
          id: `overlap-${topic}`,
          title: `"${topic}" in ${newsCount} headlines, no shown odds market`,
          detail: 'coverage without a corresponding shown probability',
          method: 'keyword count: shown news titles vs shown odds questions',
          window: 'current shown sets',
          sourceIds: ['rss:bbc/npr/aljazeera', 'polymarket:gamma'],
          inputs: ['BBC/NPR/Al Jazeera shown set · Polymarket Gamma shown set'],
        });
      }
    }
  } else if (news.length === 0 && odds.length > 0) {
    reasons.push('news OFFLINE — no odds/news overlap row');
  }

  const res =
    inputs.resilience && inputs.resilience.status !== 'OFFLINE'
      ? inputs.resilience.data
      : null;
  if (res && vix) {
    const big = res.items.find(
      (i) =>
        (i.magnitude !== null && i.magnitude >= 6) ||
        i.severityLabel.startsWith('Extreme'),
    );
    if (big && vix.value < 20) {
      items.push({
        id: 'hazard-vs-vix',
        title: 'Major hazard active while VIX < 20',
        detail: `${big.severityLabel} — ${big.title} · VIX ${vix.value.toFixed(2)}`,
        method: 'presence: M≥6 quake or Extreme alert in shown set AND VIX < 20',
      window: 'current feeds vs latest daily close',
      sourceIds: ['usgs/nws:resilience', 'fred:VIXCLS'],
        inputs: [`${big.source} · ${big.time} · VIX obs ${vix.obsDate} (FRED)`],
      });
    }
  }

  return { items, reasons };
}

export async function getDivergences(): Promise<FeedResult<DivergencesData>> {
  const [odds, news, markets, resilience] = await Promise.all([
    getOdds(),
    getNews(),
    getMarketsFull(),
    getResilience(),
  ]);
  const data = computeDivergences({ odds, news, markets, resilience });
  const asOfs = [
    odds.asOf,
    news.asOf,
    markets.quotes.asOf,
    markets.yields.asOf,
    markets.fred.asOf,
    resilience.asOf,
  ].filter((a): a is string => a !== null);
  if (data.items.length === 0 || asOfs.length === 0) {
    return {
      status: 'OFFLINE',
      source: 'MODEL · derived from live feeds',
      asOf: null,
      data,
    };
  }
  return {
    status: 'MODEL',
    source: 'MODEL · derived from live feeds',
    // Oldest input fetch: the derivation is only as fresh as its stalest leg.
    asOf: asOfs.sort()[0],
    data,
  };
}
