import { redirect } from 'next/navigation';
import TerminalChrome, {
  headerStatusFromFeeds,
} from '@/app/components/TerminalChrome';
import MapPanel from '@/app/components/MapPanel';
import { getSession } from '@/lib/auth';
import { getCredentialsForUser, getUserById } from '@/lib/store';

export const dynamic = 'force-dynamic';

/**
 * MAP tab — auth-gated shell around MapPanel, which fetches its own data
 * server-side (no props). Header status is the shared feed status
 * (odds/news/markets), same semantics as the NOW tab; the map's own
 * provenance is MapPanel's to label (LIVE/CACHED/OFFLINE/MODEL + as_of).
 */
export default async function MapPage() {
  const session = await getSession();
  if (!session) redirect('/');
  const user = await getUserById(session.userId);
  if (!user) redirect('/');

  const [credentials, status] = await Promise.all([
    getCredentialsForUser(user.id),
    headerStatusFromFeeds(),
  ]);

  return (
    <TerminalChrome
      active="map"
      username={user.username}
      passkeyCount={credentials.length}
      status={status}
      postureLines={[
        `signed in as ${user.username} · ${credentials.length} passkey${credentials.length === 1 ? '' : 's'}`,
        `feeds ${status} (odds · news · markets)`,
        'map provenance is labeled on the panel itself',
        'Grok lane not connected — no API key configured',
      ]}
    >
      <MapPanel />
    </TerminalChrome>
  );
}
