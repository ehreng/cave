import { Suspense } from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import LaneList from '../components/LaneList';
import ProvenanceBadge from '../components/ProvenanceBadge';
import ResilienceRail from '../components/ResilienceRail';
import MapPanel from '../components/MapPanel';
import TerminalChrome from '../components/TerminalChrome';
import { getSession } from '@/lib/auth';
import {
  getCredentialsForUser,
  getUserById,
  listPositions,
  listTheses,
  listWatchlist,
  summarizePositions,
} from '@/lib/store';
import {
  getDivergences,
  getFred,
  getMarkets,
  getNews,
  getOdds,
  getResilience,
  getYields,
} from '@/lib/feeds';

export const dynamic = 'force-dynamic';

/**
 * NOW — data-rich decision screen. POSTURE strip, odds top, capped news,
 * live resilience rail, markets/yields, MODEL divergences, thesis summary,
 * map lower-right. Every external value carries status + source + as_of;
 * failures render OFFLINE, never stale-as-live. Server-rendered; times
 * America/Denver. No chatbot surface — palette is nav + quick capture.
 */

const timeFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Denver',
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  hour12: false, timeZoneName: 'short',
});
const fmtAsOf = (iso: string | null) => (iso ? timeFmt.format(new Date(iso)) : null);
const fmtClock = (iso: string | null) => (iso ? timeFmt.format(new Date(iso)) : '—');
const fmtUsd = (n: number) =>
  n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(1)}M`
  : n >= 1_000 ? `$${(n / 1_000).toFixed(0)}K` : `$${n.toFixed(0)}`;
const fmtPrice = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n >= 100 ? 0 : 2 });
const signed = (n: number, digits = 1) => `${n >= 0 ? '+' : ''}${n.toFixed(digits)}`;
const deltaCls = (n: number | null) =>
  n === null || n === 0 ? 'delta-flat' : n > 0 ? 'delta-up' : 'delta-down';

/**
 * Age tag for a feed as_of, computed server-side at render. STALE means
 * older than the feed's own cache TTL — the value may still be shown,
 * but it is labeled, never passed off as fresh.
 */
function laneMeta(asOfIso: string | null): string {
  if (!asOfIso) return 'as_of —';
  const ageMs = Date.now() - Date.parse(asOfIso);
  const age =
    ageMs < 60_000
      ? `${Math.max(0, Math.round(ageMs / 1000))}s`
      : ageMs < 3_600_000
        ? `${Math.round(ageMs / 60_000)}m`
        : `${(ageMs / 3_600_000).toFixed(1)}h`;
  return `as_of ${fmtClock(asOfIso)} · age ${age}`;
}

function ageTag(asOfIso: string | null, ttlSeconds: number): string {
  if (!asOfIso) return 'as_of —';
  const ageMs = Date.now() - Date.parse(asOfIso);
  const age =
    ageMs < 60_000
      ? `${Math.max(0, Math.round(ageMs / 1000))}s`
      : ageMs < 3_600_000
        ? `${Math.round(ageMs / 60_000)}m`
        : `${(ageMs / 3_600_000).toFixed(1)}h`;
  const stale = ageMs > ttlSeconds * 1000;
  return `as_of ${fmtClock(asOfIso)} · ${stale ? 'STALE ' : ''}age ${age}`;
}

/** Tiny sparkline from a real fetched series only; renders nothing if <2 pts. */
function Spark({ points, label }: { points: number[]; label: string }) {
  if (points.length < 2) return null;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const coords = points
    .map((p, i) => `${((i / (points.length - 1)) * 56).toFixed(1)},${(14 - ((p - min) / span) * 12).toFixed(1)}`)
    .join(' ');
  return (
    <svg className="spark" viewBox="0 0 56 16" width="56" height="16" role="img" aria-label={`${label} recent series`}>
      <polyline points={coords} fill="none" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

/** FRED leg can be slow/throttled — stream it in behind Suspense. */
async function FredPanel() {
  const fred = await getFred();
  if (fred.status === 'OFFLINE' || fred.data.quotes.length === 0) {
    return <p className="meta">BRENT / WTI / VIX (FRED daily): OFFLINE this cycle — source throttled or unreachable. No print invented.</p>;
  }
  return (
    <>
      <div className="mkt-row num">
        {fred.data.quotes.map((q) => (
          <span key={q.id} className="mkt-quote">
            {q.label} <strong>{q.value.toLocaleString('en-US', { maximumFractionDigits: 2 })}</strong>{' '}
            <span className="meta">{q.unit} · obs {q.obsDate}</span>{' '}
            {q.changePct !== null && <span className={deltaCls(q.changePct)}>{signed(q.changePct, 2)}%</span>}{' '}
            <Spark points={q.series.map((s) => s.value)} label={q.label} />
          </span>
        ))}
      </div>
      <p className="meta">FRED daily closes lag several days; obs date shown per value. Spot gold: no verified no-key source — PAXG proxy above.</p>
    </>
  );
}

export default async function Dashboard() {
  const session = await getSession();
  if (!session) redirect('/');
  const user = await getUserById(session.userId);
  if (!user) redirect('/');
  const credentials = await getCredentialsForUser(user.id);

  const [odds, news, quotes, yields, resilience, divergences, theses, watchlist, positions] =
    await Promise.all([
      getOdds(), getNews(), getMarkets(), getYields(), getResilience(),
      getDivergences(), listTheses(user.id), listWatchlist(user.id), listPositions(user.id),
    ]);
  const portfolio = summarizePositions(positions);

  const feeds = [odds, news, quotes, yields, resilience];
  const liveCount = feeds.filter(
    (f) => f.status === 'LIVE' || f.status === 'CACHED',
  ).length;
  const anyData = feeds.some((f) => f.status !== 'OFFLINE');
  const headerStatus =
    liveCount === feeds.length ? 'LIVE' : anyData ? 'DEGRADED' : 'OFFLINE';

  const topMover = [...odds.data]
    .filter((m) => m.change24hPp !== null)
    .sort((a, b) => Math.abs(b.change24hPp!) - Math.abs(a.change24hPp!))[0];
  // One line per metric; MOVERS/HAZARDS/BOOK jump to their panel.
  const postureItems: { label: string; text: string; href?: string; age?: string }[] = [
    { label: 'FEEDS', text: `${liveCount}/${feeds.length} live` },
    {
      label: 'MOVERS',
      text: topMover
        ? `${topMover.question} — ${topMover.outcome} ${topMover.probabilityPct.toFixed(1)}% (${signed(topMover.change24hPp!)}pp 24h)`
        : '—',
      href: '#panel-odds',
      age: ageTag(odds.asOf, 60),
    },
    {
      label: 'LEAD',
      text: news.data.items[0]
        ? `${news.data.items[0].source}: ${news.data.items[0].title}`
        : '—',
      href: '#panel-news',
      age: ageTag(news.asOf, 300),
    },
    {
      label: 'HAZARDS',
      text: `${resilience.data.counts.quakes} quakes M4.5+ · ${resilience.data.counts.utahAlerts} UT alerts · ${resilience.data.counts.nationalSevere} US severe`,
      href: '#panel-rail',
      age: ageTag(resilience.asOf, 300),
    },
    {
      label: 'BOOK',
      text: `${theses.length} theses · ${watchlist.length} watch · ${positions.length} positions · cost ${fmtPrice(portfolio.totalCostBasis)}`,
      href: '#panel-book',
    },
  ];
  const postureLines = postureItems.map(
    (i) => `${i.label} ${i.text}${i.age ? ` · ${i.age}` : ''}`,
  );

  const lanes = [
    { name: 'ODDS', detail: odds.source, status: odds.status, meta: laneMeta(odds.asOf), href: '#panel-odds', action: 'Open' },
    { name: 'NEWS', detail: news.source, status: news.status, meta: laneMeta(news.asOf), href: '#panel-news', action: 'Open' },
    { name: 'RAIL', detail: resilience.source, status: resilience.status, meta: laneMeta(resilience.asOf), href: '#panel-rail', action: 'Open' },
    { name: 'SPOTS', detail: quotes.source, status: quotes.status, meta: laneMeta(quotes.asOf), href: '#panel-book', action: 'Open' },
    { name: 'CURVE', detail: yields.source, status: yields.status, meta: laneMeta(yields.asOf), href: '#panel-book', action: 'Open' },
    { name: 'MODEL', detail: divergences.source, status: divergences.status, meta: laneMeta(divergences.asOf), href: '#panel-book', action: 'Open' },
  ];
  const windowed = lanes.filter((lane) => lane.status !== 'MODEL');
  const fresh = windowed.filter((lane) => lane.status === 'LIVE' || lane.status === 'CACHED').length;

  return (
    <TerminalChrome active="now" username={user.username} passkeyCount={credentials.length}
      status={headerStatus} postureLines={postureLines}>
      <div className="posture num" aria-label="Posture summary">
        {postureItems.map((item) => {
          const inner = (
            <>
              <strong className="posture-label">{item.label}</strong> {item.text}
              {item.age && <span className="posture-age"> · {item.age}</span>}
            </>
          );
          return item.href ? (
            <a key={item.label} className="posture-item posture-link" href={item.href} title={`Jump to ${item.label} panel`}>
              {inner}
            </a>
          ) : (
            <span key={item.label} className="posture-item">{inner}</span>
          );
        })}
      </div>

      <LaneList
        label="Lanes"
        count={`${fresh} of ${windowed.length} inside their window`}
        items={lanes}
      />

      <div className="grid">
        <section className="panel area-odds" id="panel-odds">
          <h2>ODDS · POLYMARKET <ProvenanceBadge status={odds.status} source={odds.source} asOf={fmtAsOf(odds.asOf)} /></h2>
          {odds.data.length === 0 ? (
            <p className="meta">No odds source connected this cycle. Nothing here is a live probability.</p>
          ) : (
            <ul className="odds-list">
              {odds.data.map((m) => (
                <li key={m.slug} className="odds-row num">
                  <a href={`https://polymarket.com/market/${m.slug}`} target="_blank" rel="noreferrer">{m.question}</a>
                  <span className="odds-cat meta">{m.category}</span>
                  <span className="odds-prob">{m.outcome} {m.probabilityPct.toFixed(1)}%</span>
                  <span className={deltaCls(m.change24hPp)}>{m.change24hPp !== null ? `${signed(m.change24hPp)}pp 24h` : '—'}</span>
                  <span className="meta">{fmtUsd(m.volume24hUsd)} vol</span>
                </li>
              ))}
            </ul>
          )}
          <p className="meta">Geopolitics/politics/macro favored over sports/longshots (keyword + event-field filter, volume tiebreak).</p>
        </section>

        <section className="panel area-news" id="panel-news">
          <h2>NEWS <ProvenanceBadge status={news.status} source={news.source} asOf={fmtAsOf(news.asOf)} /></h2>
          <div className="meta num">{news.data.items.length} shown (hard cap 8) · newest first · text-only
            {news.data.failedSources.length > 0 && ` · failed: ${news.data.failedSources.join(', ')}`}</div>
          {news.data.items.length === 0 ? (
            <p className="meta">No headlines fetched this cycle.</p>
          ) : (
            <ul className="news-list">
              {news.data.items.map((item) => (
                <li key={item.link} className="news-row">
                  <span className="meta num">{fmtClock(item.publishedAt)} · {item.source}</span>{' '}
                  <a href={item.link} target="_blank" rel="noreferrer">{item.title}</a>
                </li>
              ))}
            </ul>
          )}
          {news.data.overflow > 0 && (
            <details className="news-overflow">
              <summary className="meta num">
                +{news.data.overflow} more in overflow
                {news.data.overflowItems.length < news.data.overflow
                  ? ` (showing next ${news.data.overflowItems.length})`
                  : ''}
              </summary>
              <ul className="news-list">
                {news.data.overflowItems.map((item) => (
                  <li key={item.link} className="news-row">
                    <span className="meta num">{fmtClock(item.publishedAt)} · {item.source}</span>{' '}
                    <a href={item.link} target="_blank" rel="noreferrer">{item.title}</a>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <p className="meta">Text-only by design: external publisher images would leak your IP to third parties and break the zero-tracker rule, so no graphics are loaded even when feeds offer them.</p>
        </section>

        <ResilienceRail />

        <section className="panel area-markets" id="panel-book">
          <h2>MARKETS <ProvenanceBadge status={quotes.status} source={quotes.source} asOf={fmtAsOf(quotes.asOf)} /></h2>
          {quotes.data.length === 0 ? (
            <p className="meta">No spot source connected this cycle.</p>
          ) : (
            <div className="mkt-row num">
              {quotes.data.map((q) => (
                <span key={q.pair} className="mkt-quote">
                  {q.label} <strong>{fmtPrice(q.priceUsd)}</strong>{' '}
                  {q.change24hPct !== null && <span className={deltaCls(q.change24hPct)}>{signed(q.change24hPct, 2)}% 24h</span>}{' '}
                  <Spark points={q.sparkline} label={q.label} />
                </span>
              ))}
            </div>
          )}
          <h2 className="sub-head">YIELDS · US TREASURY <ProvenanceBadge status={yields.status} source={yields.source} asOf={fmtAsOf(yields.asOf)} /></h2>
          {yields.data ? (
            <div className="mkt-row num">
              {yields.data.tenors.map((t) => (
                <span key={t.label} className="mkt-quote">
                  {t.label} <strong>{t.ratePct.toFixed(2)}%</strong>{' '}
                  {t.changeBp !== null && <span className={deltaCls(t.changeBp)}>{signed(t.changeBp, 0)}bp</span>}{' '}
                  <Spark points={t.series} label={`${t.label} yield`} />
                </span>
              ))}
              <span className="mkt-quote">2s10s <strong>{signed(yields.data.spread2s10sBp, 0)}bp</strong>
                {yields.data.spread2s10sChangeBp !== null && <> <span className={deltaCls(yields.data.spread2s10sChangeBp)}>{signed(yields.data.spread2s10sChangeBp, 0)}bp d/d</span></>}
              </span>
              <span className="meta">obs {yields.data.obsDate}</span>
            </div>
          ) : (
            <p className="meta">Treasury yield curve OFFLINE this cycle.</p>
          )}
          <Suspense fallback={<p className="meta">BRENT / WTI / VIX (FRED daily): loading…</p>}>
            <FredPanel />
          </Suspense>

          <h2 className="sub-head">DIVERGENCES <ProvenanceBadge status={divergences.status} source={divergences.source} asOf={fmtAsOf(divergences.asOf)} /></h2>
          {divergences.data.items.length === 0 ? (
            <p className="meta">No divergences derived. {divergences.data.reasons.join(' ')}</p>
          ) : (
            <ul className="div-list">
              {divergences.data.items.map((d) => (
                <li key={d.id} className="div-row">
                  <span className="tag tag-model">MODEL</span>{' '}
                  <strong>{d.title}</strong> — {d.detail}
                  <div className="meta num">
                    {d.method} · window {d.window} · src {d.sourceIds.join(', ')}
                  </div>
                  <details className="div-inspect">
                    <summary className="meta">inspect inputs</summary>
                    <ul className="div-inputs meta num">
                      {d.inputs.map((input) => (
                        <li key={input}>{input}</li>
                      ))}
                    </ul>
                    <p className="meta">Inference derived from the inputs above — not a live print.</p>
                  </details>
                </li>
              ))}
            </ul>
          )}

          <h2 className="sub-head">THESIS / BOOK <span className="tag">YOUR DATA</span></h2>
          <p className="meta num">
            {theses.length} theses · {watchlist.length} watchlist · {positions.length} positions ·
            cost basis {fmtPrice(portfolio.totalCostBasis)} · live valuation unavailable (no verified price for arbitrary symbols) ·{' '}
            <Link href="/dashboard/venture">manage in VENTURE [3]</Link>
          </p>
          {theses.slice(0, 3).map((t) => (
            <p key={t.id} className="meta">▸ {t.title} <span className="num">conviction {t.conviction}/5{t.horizon ? ` · ${t.horizon}` : ''}</span></p>
          ))}
        </section>

        <MapPanel />
      </div>
    </TerminalChrome>
  );
}
