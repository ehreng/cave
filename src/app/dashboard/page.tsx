import { redirect } from 'next/navigation';
import DashboardActions from '../components/DashboardActions';
import ProvenanceBadge from '../components/ProvenanceBadge';
import { getSession } from '@/lib/auth';
import { getCredentialsForUser, getUserById } from '@/lib/store';

export const dynamic = 'force-dynamic';

/**
 * Protected terminal shell — NOW layout.
 * Grid areas: odds (full-width top), news (left/center, capped),
 * rail (resilience/SHTF, right), markets + divergences/thesis
 * (secondary), map (lower-right desktop). Mobile stacks in that order.
 *
 * Every panel is honestly labeled OFFLINE/empty — no invented odds,
 * headlines, market prints, telemetry, or feeds. Data integrations land
 * one vertical slice at a time, each with source + as_of + status label
 * (LIVE / CACHED / OFFLINE / MODEL). See AGENTS.md and
 * docs/collaboration.md.
 */
export default async function Dashboard() {
  const session = await getSession();
  if (!session) redirect('/');
  const user = await getUserById(session.userId);
  if (!user) redirect('/');
  const credentials = await getCredentialsForUser(user.id);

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
        <span className="term-live">OFFLINE</span>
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
          <h2>ODDS · POLYMARKET <ProvenanceBadge status="OFFLINE" /></h2>
          <p className="meta">
            No odds source connected. Nothing here is a live probability.
          </p>
        </section>

        <section className="panel area-news" aria-label="News">
          <h2>NEWS <ProvenanceBadge status="OFFLINE" /></h2>
          <div className="meta">0 · newest first · text-first, capped</div>
          {/* Capped list: .news-list caps height and scrolls/overflows
              explicitly; at most 2–3 .news-media chart/graphic slots,
              each height-constrained in CSS. No feed connected yet. */}
          <ul className="news-list">
            <li className="meta">No curated headlines yet. No feed is connected.</li>
          </ul>
          <p className="meta news-overflow" aria-hidden="true">+0 more</p>
        </section>

        <aside className="panel area-rail" aria-label="Resilience">
          <h2>RESILIENCE / SHTF <ProvenanceBadge status="OFFLINE" /></h2>
          <p className="meta">
            No resilience sources connected. Rail stays empty rather than
            inventing posture, supply, or threat signals.
          </p>
        </aside>

        <section className="panel area-markets" aria-label="Markets">
          <h2>MARKETS <ProvenanceBadge status="OFFLINE" /></h2>
          <p className="meta num">BRENT–WTI — · HEAT — · TEMP —</p>
          <p className="meta num">Yields: 2Y — · 3M — · 5Y — · 10Y — · 30Y — · 2s10s —</p>
          <p className="meta">No market source connected. Nothing here is a live print.</p>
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
