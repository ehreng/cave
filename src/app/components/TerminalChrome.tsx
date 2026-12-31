import type { ReactNode } from 'react';
import Link from 'next/link';
import { cookies } from 'next/headers';
import CommandPalette from './CommandPalette';
import DashboardActions from './DashboardActions';
import Prefs from './Prefs';
import { COPY, parseLang, parseScheme, parseSize, parseView } from './houseCopy';
import { getMarkets, getNews, getOdds } from '@/lib/feeds';

/**
 * Terminal chrome shared by all four tabs — compact, no wasted vertical
 * space. Server component: header (brand, real nav links, feed status,
 * command palette), a small side readout, page content,
 * DashboardActions dock at the bottom.
 *
 * Status semantics match the NOW tab: LIVE when odds+news+markets are all
 * non-OFFLINE, DEGRADED when some are, OFFLINE when none are. Pages that
 * do not already fetch feeds can call headerStatusFromFeeds() (TTL-cached
 * in src/lib/feeds.ts) so the indicator means the same thing on every tab
 * instead of guessing.
 *
 * Styling: existing term- and sec-readout classes plus tc- hooks
 * (globals.css is coordinator-owned). Nav links are <a>, so tc-nav-link
 * must carry the box styling .term-tabs span has today.
 */

export type TerminalTab = 'now' | 'map' | 'venture' | 'bots' | 'tape' | 'prints' | 'desk' | 'sanctuary';
export type TerminalStatus = 'LIVE' | 'DEGRADED' | 'OFFLINE';

const NAV: { tab: TerminalTab; label: string; href: string }[] = [
  { tab: 'now', label: '[1] NOW', href: '/dashboard' },
  { tab: 'map', label: '[2] MAP', href: '/dashboard/map' },
  { tab: 'venture', label: '[3] BOOK', href: '/dashboard/venture' },
  { tab: 'bots', label: '[4] BOTS', href: '/dashboard/bots' },
  { tab: 'tape', label: '[5] RECORD', href: '/dashboard/tape' },
  { tab: 'prints', label: '[6] ENTRIES', href: '/dashboard/prints' },
  { tab: 'desk', label: '[7] FILE', href: '/dashboard/desk' },
  { tab: 'sanctuary', label: 'SANCTUARY', href: '/dashboard/sanctuary' },
];

export async function headerStatusFromFeeds(): Promise<TerminalStatus> {
  const [odds, news, markets] = await Promise.all([
    getOdds(),
    getNews(),
    getMarkets(),
  ]);
  const liveCount = [odds, news, markets].filter(
    (f) => f.status === 'LIVE' || f.status === 'CACHED',
  ).length;
  const anyData = [odds, news, markets].some((f) => f.status !== 'OFFLINE');
  return liveCount === 3 ? 'LIVE' : anyData ? 'DEGRADED' : 'OFFLINE';
}

export default async function TerminalChrome({
  active,
  username,
  passkeyCount,
  status,
  postureLines,
  children,
}: {
  active: TerminalTab;
  username: string;
  passkeyCount: number;
  status: TerminalStatus;
  /** Compact POSTURE lines for the command palette; page-supplied. */
  postureLines?: string[];
  children: ReactNode;
}) {
  const posture = postureLines ?? [
    `signed in as ${username} · ${passkeyCount} passkey${passkeyCount === 1 ? '' : 's'}`,
    `feeds ${status} (odds · news · markets)`,
  ];
  const jar = await cookies();
  const lang = parseLang(jar.get('cave_lang')?.value);
  const copy = COPY[lang];
  const scheme = parseScheme(jar.get('cave_scheme')?.value);
  const size = parseSize(jar.get('cave_size')?.value);
  const view = parseView(jar.get('cave_view')?.value);
  const authLine = `${copy.authPrivate} · ${copy.authTrackers} · ${copy.authTokens} · ${copy.authSigned} ${username} · ${passkeyCount} ${passkeyCount === 1 ? copy.authPasskeyOne : copy.authPasskeyMany}`;

  return (
    <main className="term tc-shell">
      <header className="term-top tc-top">
        <div className="term-brand tc-brand">Cave</div>
        <nav className="term-tabs tc-nav" aria-label="Terminal tabs">
          {NAV.map((item) =>
            item.tab === active ? (
              <Link
                key={item.tab}
                href={item.href}
                className="tc-nav-link active"
                aria-current="page"
              >
                {item.label}
              </Link>
            ) : (
              <Link key={item.tab} href={item.href} className="tc-nav-link">
                {item.label}
              </Link>
            ),
          )}
        </nav>
        <div className="term-side">
          <p className="sec-readout tc-sec-readout" title={authLine}>
            {authLine}
          </p>
          <details className="site-drop" id="term-menu">
            <summary>{copy.menu}</summary>
            <div className="site-drop-panel">
              <Prefs scheme={scheme} lang={lang} size={size} view={view} copy={copy} />
            </div>
          </details>
          <span
            className={`term-live tc-status tc-status-${status.toLowerCase()}${
              status === 'LIVE' ? ' ok' : ''
            }`}
            role="status"
            aria-label={`Feed status ${status}`}
            title="Odds · news · markets feed status"
          >
            {status}
          </span>
          <CommandPalette postureLines={posture} />
        </div>
      </header>
      <div className="tc-main">{children}</div>
      <footer className="tc-footer">
        <DashboardActions />
      </footer>
    </main>
  );
}
