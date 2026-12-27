import { redirect } from 'next/navigation';
import TerminalChrome, {
  headerStatusFromFeeds,
} from '@/app/components/TerminalChrome';
import VentureManager from '@/app/components/VentureManager';
import { getSession } from '@/lib/auth';
import {
  getCredentialsForUser,
  getUserById,
  listAudit,
  listPositions,
  listTheses,
  listWatchlist,
  summarizePositions,
} from '@/lib/store';

export const dynamic = 'force-dynamic';

/**
 * VENTURE tab — thesis / watchlist / positions / audit for the signed-in
 * user. Auth checked server-side here (AGENTS.md rule 3); data comes from
 * the store contract listTheses/listWatchlist/listPositions/listAudit,
 * scoped by userId. Rendering and write forms live in VentureManager;
 * writes go through server actions, never from this read view.
 */

/**
 * Normalize any Date values to ISO strings before handing rows to
 * VentureManager (which may be a client component). Store rows already
 * use ISO strings for createdAt (see CaveUser/CaveCredential), so this is
 * a no-op for string fields and only guards Date-typed ones. Top-level
 * fields only.
 */
function serializeRows<T>(rows: T[]): T[] {
  return rows.map((row) => {
    if (!row || typeof row !== 'object') return row;
    const out: Record<string, unknown> = {
      ...(row as Record<string, unknown>),
    };
    for (const [key, value] of Object.entries(out)) {
      if (value instanceof Date) out[key] = value.toISOString();
    }
    return out as T;
  });
}

export default async function VenturePage() {
  const session = await getSession();
  if (!session) redirect('/');
  const user = await getUserById(session.userId);
  if (!user) redirect('/');

  const [credentials, thesis, watchlist, positions, audit, status] =
    await Promise.all([
      getCredentialsForUser(user.id),
      listTheses(user.id),
      listWatchlist(user.id),
      listPositions(user.id),
      listAudit(user.id, 50),
      headerStatusFromFeeds(),
    ]);

  return (
    <TerminalChrome
      active="venture"
      username={user.username}
      passkeyCount={credentials.length}
      status={status}
      postureLines={[
        `signed in as ${user.username} · ${credentials.length} passkey${credentials.length === 1 ? '' : 's'}`,
        `feeds ${status} (odds · news · markets)`,
        `venture: ${thesis.length} thesis · ${watchlist.length} watching · ${positions.length} positions`,
        'Grok lane not connected — no API key configured',
      ]}
    >
      <VentureManager
        thesis={serializeRows(thesis)}
        watchlist={serializeRows(watchlist)}
        positions={serializeRows(positions)}
        audit={serializeRows(audit)}
        portfolio={summarizePositions(positions)}
      />
    </TerminalChrome>
  );
}
