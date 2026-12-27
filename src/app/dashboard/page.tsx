import { redirect } from 'next/navigation';
import DashboardActions from '../components/DashboardActions';
import { getSession } from '@/lib/auth';
import { getCredentialsForUser, getUserById } from '@/lib/store';

export const dynamic = 'force-dynamic';

/**
 * Protected terminal shell. Every panel is honestly labeled OFFLINE/empty —
 * no invented market prints, telemetry, or feeds. Data integrations land
 * one vertical slice at a time, each with source + timestamp + status label
 * (LIVE / CACHED / OFFLINE / MODEL). See AGENTS.md.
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
          <span className="active">[1] NOW</span>
          <span>[2] MAP</span>
          <span>[3] VENTURE</span>
          <span>[4] BOTS</span>
        </nav>
        <span className="term-live">OFFLINE</span>
        <span className="term-k">OPSEC</span>
        <span className="term-k">⌘K</span>
      </header>
      <div className="sec-readout">
        Private Auth · Zero 3rd-Party Trackers · Token Hygiene · VIEW THESIS ·{' '}
        signed in as {user.username} · {credentials.length} passkey
        {credentials.length === 1 ? '' : 's'} registered
      </div>
      <form className="term-cmd">
        <label htmlFor="cave-cmd">⌘K</label>
        <input
          id="cave-cmd"
          placeholder="NVDA GP   NI OIL   POSTURE   HELP — command palette not wired yet"
          autoComplete="off"
          spellCheck={false}
          disabled
        />
        <button type="button" disabled>ASK</button>
      </form>

      <div className="grid">
        <section className="panel">
          <h2>LIVE STREAM <span className="tag">OFFLINE</span></h2>
          <div className="meta">0 · newest first</div>
          <p className="meta">Waiting for platinum sources. No feed is connected yet.</p>
        </section>
        <section className="panel">
          <h2>DIVERGENCES <span className="tag">OFFLINE</span></h2>
          <p className="meta">No scored divergences yet.</p>
        </section>
        <section className="panel">
          <h2>THESIS <span className="tag">OFFLINE</span></h2>
          <p className="meta">
            Watchlist / thesis / portfolio write actions are not implemented in
            this scaffold. They land only behind server-side auth checks,
            validation, persistence, and audit logging.
          </p>
        </section>
        <section className="panel">
          <h2>MARKETS <span className="tag">OFFLINE</span></h2>
          <p className="meta">BRENT–WTI — · HEAT — · TEMP —</p>
          <p className="meta">Yields: 2Y — · 3M — · 5Y — · 10Y — · 30Y — · 2s10s —</p>
          <p className="meta">No market source connected. Nothing here is a live print.</p>
        </section>
        <section className="panel">
          <h2>MAP <span className="tag">OFFLINE</span></h2>
          <p className="meta">
            Tactical map not wired in this scaffold. Map geometry will be a
            cached static asset, loaded on demand — not inlined into every page.
          </p>
        </section>
        <section className="panel">
          <h2>INTEL / ODDS / BOTS <span className="tag">OFFLINE</span></h2>
          <p className="meta">No curated headlines yet. No odds. No bots connected.</p>
        </section>
      </div>

      <DashboardActions />
    </main>
  );
}
