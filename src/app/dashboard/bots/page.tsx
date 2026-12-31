import { redirect } from 'next/navigation';
import TerminalChrome, {
  headerStatusFromFeeds,
} from '@/app/components/TerminalChrome';
import LaneList from '@/app/components/LaneList';
import ProvenanceBadge from '@/app/components/ProvenanceBadge';
import { getSession } from '@/lib/auth';
import { getCredentialsForUser, getUserById } from '@/lib/store';
import { readChorus } from './chorus';

export const dynamic = 'force-dynamic';

/**
 * BOTS tab. The only reading is the local chorus: ping files on this
 * server, no model call. It is empty when CAVE_CHORUS_DIR is unset.
 * Production does not set that directory.
 */

export default async function BotsPage() {
  const session = await getSession();
  if (!session) redirect('/');
  const user = await getUserById(session.userId);
  if (!user) redirect('/');

  const [credentials, status] = await Promise.all([
    getCredentialsForUser(user.id),
    headerStatusFromFeeds(),
  ]);
  const chorus = readChorus(process.env.CAVE_CHORUS_DIR);
  const chorusLine = !chorus.configured
    ? 'chorus: not on this server'
    : `chorus: ${chorus.fresh} of ${chorus.items.length} fresh — no model call`;

  return (
    <TerminalChrome
      active="bots"
      username={user.username}
      passkeyCount={credentials.length}
      status={status}
      postureLines={[
        `signed in as ${user.username} · ${credentials.length} passkey${credentials.length === 1 ? '' : 's'}`,
        `feeds ${status} (odds · news · markets)`,
        chorusLine,
      ]}
    >
      <section className="panel tc-bots" aria-label="Chorus">
        <h2>
          CHORUS{' '}
          <ProvenanceBadge
            status={
              !chorus.configured
                ? 'OFFLINE'
                : chorus.fresh > 0
                  ? 'LIVE'
                  : chorus.items.length > 0
                    ? 'STALE'
                    : 'OFFLINE'
            }
            asOf={chorus.asOf}
            source={chorus.configured ? 'local ping files' : undefined}
          />
        </h2>
        <p className="meta">
          {chorus.configured
            ? 'Each row is a status file on this server. A fresh ping is under 25 minutes old. The timer checks loopback ports and does not call a model.'
            : 'No chorus directory is configured on this server. Nothing was inferred.'}
        </p>
        <LaneList
          label="Pings"
          count={
            chorus.configured
              ? `${chorus.fresh} of ${chorus.items.length} fresh`
              : '0 of 0 on this server'
          }
          items={
            chorus.configured
              ? chorus.items
              : [
                  {
                    name: 'Chorus',
                    detail: 'The ledger is not on this server.',
                    status: 'OFFLINE',
                    meta: 'CAVE_CHORUS_DIR unset',
                  },
                ]
          }
        />
        <LaneList
          label="Shared work"
          count={
            chorus.work.length === 0
              ? 'empty'
              : `${chorus.work.length} open`
          }
          items={
            chorus.work.length > 0
              ? chorus.work
              : [
                  {
                    name: 'Queue',
                    detail: 'No shared task is waiting.',
                    status: 'EMPTY',
                    meta: 'offer, take, done',
                  },
                ]
          }
        />
      </section>
    </TerminalChrome>
  );
}
