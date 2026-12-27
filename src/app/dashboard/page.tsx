import { redirect } from 'next/navigation';
import DashboardActions from '../components/DashboardActions';
import ProvenanceBadge from '../components/ProvenanceBadge';
import { getSession } from '@/lib/auth';
import { getCredentialsForUser, getUserById } from '@/lib/store';
import { getMarkets, getNews, getOdds } from '@/lib/feeds';

export const dynamic = 'force-dynamic';

/**
 * Protected terminal shell — NOW layout.
 * Grid areas: odds (full-width top), news (left/center, capped),
 * rail (resilience/SHTF, right), markets + divergences/thesis
 * (secondary), map (lower-right desktop). Mobile stacks in that order.
 *
 * Live slices: Polymarket odds, RSS news, Coinbase spot — each via
 * src/lib/feeds.ts with status + source + as_of provenance. On fetch
 * failure a panel renders OFFLINE/empty, never stale-as-live.
 * Resilience/map/divergences/thesis stay OFFLINE placeholders.
 * All rendering is server-side; times in America/Denver.
 * See AGENTS.md and docs/collaboration.md.
 */

const timeFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Denver',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZoneName: 'short',
});

function fmtAsOf(iso: string | null): string | null {
  return iso ? timeFmt.format(new Date(iso)) : null;
}

function fmtClock(iso: string | null): string {
  return iso ? timeFmt.format(new Date(iso)) : '—';
}

function fmtUsd(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(0)}K`;
  return `$${n.toFixed(0)}`;
}

function fmtPrice(n: number): string {
  return n.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: n >= 100 ? 0 : 2,
  });
}

export default async function Dashboard() {
  const session = await getSession();
  if (!session) redirect('/');
  const user = await getUserById(session.userId);
  if (!user) redirect('/');
  const credentials = await getCredentialsForUser(user.id);

  const [odds, news, markets] = await Promise.all([
    getOdds(),
    getNews(),
    getMarkets(),
  ]);
  const liveCount = [odds, news, markets].filter(
    (f) => f.status !== 'OFFLINE',
  ).length;
  const headerStatus =
    liveCount === 3 ? 'LIVE' : liveCount > 0 ? 'DEGRADED' : 'OFFLINE';

  return (
    <main className="term">
      <header className="term-top">
        <div className="term-brand">CAVE</div>
        <nav className="term-tabs" aria-label="Terminal tabs">
          <span className="active" aria-current="page">[1] NOW</span>
          <span aria-disabled="true" title="Not wired yet">[2] MAP</span>
          <span aria-disabled="true" title="Not wired yet">[3] VENTURE</span>
          <span aria-disabled="true" title="Not wired yet">[4] BOTS</span>
        </nav>
        <span className={headerStatus === 'LIVE' ? 'term-live ok' : 'term-live'}>
          {headerStatus}
        </span>
        <span className="term-k" aria-disabled="true" title="Not wired yet">OPSEC</span>
        <span className="term-k" aria-disabled="true" title="Command palette not wired yet">⌘K</span>
      </header>
      <div className="sec-readout">
        Private Auth · Zero 3rd-Party Trackers · Token Hygiene ·{' '}
        signed in as {user.username} · {credentials.length} passkey
        {credentials.length === 1 ? '' : 's'} registered
      </div>
      <form className="term-cmd" aria-label="Command palette (not wired yet)">
        <label htmlFor="cave-cmd">⌘K</label>
        <input
          id="cave-cmd"
          placeholder="Command palette lands next — NVDA GP · NI OIL · POSTURE · HELP"
          autoComplete="off"
          spellCheck={false}
          disabled
          aria-describedby="cave-cmd-note"
        />
        <button type="button" disabled>ASK</button>
      </form>
      <p className="meta cmd-note" id="cave-cmd-note">
        Read-only shell. Commands, writes, alerts, and exports stay disabled
        until each lands behind server-side auth, validation, and audit logging.
      </p>

      <div className="grid">
        <section className="panel area-odds" aria-label="Polymarket odds">
          <h2>
            ODDS · POLYMARKET{' '}
            <ProvenanceBadge
              status={odds.status}
              source={odds.source}
              asOf={fmtAsOf(odds.asOf)}
            />
          </h2>
          {odds.data.length > 0 ? (
            <ul className="odds-list num">
              {odds.data.map((m) => (
                <li key={m.slug}>
                  <a
                    href={`https://polymarket.com/market/${m.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {m.question}
                  </a>
                  <span className="odds-prob">
                    {m.outcome} {m.probabilityPct.toFixed(1)}%
                  </span>
                  <span className="meta">vol 24h {fmtUsd(m.volume24hUsd)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="meta">
              Odds fetch failed. Nothing here is a live probability.
            </p>
          )}
        </section>

        <section className="panel area-news" aria-label="News">
          <h2>
            NEWS{' '}
            <ProvenanceBadge
              status={news.status}
              source={news.source}
              asOf={fmtAsOf(news.asOf)}
            />
          </h2>
          <div className="meta">
            {news.data.items.length} · newest first · text-first, capped
            {news.data.failedSources.length > 0 &&
              news.data.items.length > 0
              ? ` · down: ${news.data.failedSources.join(', ')}`
              : ''}
          </div>
          {/* Capped list: .news-list caps height and scrolls/overflows
              explicitly; at most 2–3 .news-media chart/graphic slots,
              each height-constrained in CSS. Media slots stay empty
              until a curated source lands. */}
          <ul className="news-list">
            {news.data.items.length > 0 ? (
              news.data.items.map((item) => (
                <li key={item.link}>
                  <a href={item.link} target="_blank" rel="noopener noreferrer">
                    {item.title}
                  </a>{' '}
                  <span className="meta num">
                    {item.source} · {fmtClock(item.publishedAt)}
                  </span>
                </li>
              ))
            ) : (
              <li className="meta">News fetch failed. No headlines shown.</li>
            )}
          </ul>
          <p className="meta news-overflow">+{news.data.overflow} more</p>
        </section>

        <aside className="panel area-rail" aria-label="Resilience">
          <h2>RESILIENCE / SHTF <ProvenanceBadge status="OFFLINE" /></h2>
          <p className="meta">
            No resilience sources connected. Rail stays empty rather than
            inventing posture, supply, or threat signals.
          </p>
        </aside>

        <section className="panel area-markets" aria-label="Markets">
          <h2>
            MARKETS{' '}
            <ProvenanceBadge
              status={markets.status}
              source={markets.source}
              asOf={fmtAsOf(markets.asOf)}
            />
          </h2>
          {markets.data.length > 0 ? (
            <p className="num">
              {markets.data
                .map((q) => `${q.pair} ${fmtPrice(q.priceUsd)}`)
                .join(' · ')}
            </p>
          ) : (
            <p className="meta">Spot fetch failed. Nothing here is a live print.</p>
          )}
          <p className="meta num">
            BRENT–WTI — · HEAT — · TEMP — · Yields 2Y — · 10Y — · 30Y —
          </p>
          <p className="meta">
            No reliable free no-key source verified for energy/yields yet
            (Stooq CSV endpoint 404 on 2026-12-27); those stay OFFLINE
            rather than scraped or invented.
          </p>
          <h2 className="panel-sub">DIVERGENCES <ProvenanceBadge status="OFFLINE" /></h2>
          <p className="meta">No scored divergences yet.</p>
          <h2 className="panel-sub">THESIS <ProvenanceBadge status="OFFLINE" /></h2>
          <p className="meta">
            Watchlist / thesis / portfolio write actions are not implemented.
            They land only behind server-side auth checks, validation,
            persistence, and audit logging.
          </p>
        </section>

        <section className="panel area-map" aria-label="Map">
          <h2>MAP <ProvenanceBadge status="OFFLINE" /></h2>
          <p className="meta">
            Tactical map not wired yet. Map geometry will be a cached static
            asset, loaded on demand — not inlined into every page.
          </p>
        </section>
      </div>

      <DashboardActions />
    </main>
  );
}
