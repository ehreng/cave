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
 * BOTS tab. The four model lanes stay OFFLINE until a server-only key,
 * a budget cap, MODEL labeling, and an audit log exist together.
 * The chorus is separate: local ping files, no model call. It renders
 * only when CAVE_CHORUS_DIR points at a directory on this server.
 */

const BOTS: { name: string; job: string; needs: string }[] = [
  {
    name: 'Grok analyst',
    job: 'On-demand analysis over terminal data (the ASK lane)',
    needs: 'Server-only xAI API key · budget cap · MODEL label · audit log',
  },
  {
    name: 'News triage',
    job: 'Rank/cluster RSS headlines against watchlist + thesis',
    needs: 'Model key (server-only) · budget cap · MODEL label · audit log',
  },
  {
    name: 'Odds watcher',
    job: 'Alert when tracked Polymarket probabilities move past a threshold',
    needs: 'Threshold rules · alert channel · audit log (no model key)',
  },
  {
    name: 'Resilience monitor',
    job: 'Watch resilience/SHTF sources for the NOW rail',
    needs: 'Verified sources first · MODEL label · audit log',
  },
];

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
        `model lanes: 0 of ${BOTS.length} connected — all OFFLINE`,
        chorusLine,
        'Grok lane not connected — no API key configured',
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

      <section className="panel tc-bots" aria-label="Bot registry">
        <h2>
          BOTS <ProvenanceBadge status="OFFLINE" />
        </h2>
        <p className="meta">
          Planned automation only. No bot is connected, nothing is running,
          and there is no activity to show. Cave is a data-rich decision
          environment first — bots earn their place by labeling output
          MODEL, staying inside a budget cap, and writing to the audit log.
        </p>
        <LaneList
          label="Registry"
          count={`0 of ${BOTS.length} connected`}
          items={BOTS.map((bot) => ({
            name: bot.name,
            detail: bot.job,
            status: 'OFFLINE',
            meta: bot.needs,
          }))}
        />
      </section>

      <section
        className="panel tc-bots-spec"
        id="grok-lane-spec"
        aria-label="Grok lane spec"
      >
        <h2>
          GROK LANE — SPEC <ProvenanceBadge status="OFFLINE" />
        </h2>
        <p className="meta">
          The ASK command in the palette (⌘K) is intentionally disabled:
          &ldquo;Grok lane not connected — no API key configured. Nothing
          was sent.&rdquo; It stays that way until all of the following
          land together:
        </p>
        <ul className="tc-bots-spec-list">
          <li>
            <strong>Server-only key.</strong> xAI API key in a server env
            var only — never <code>NEXT_PUBLIC_*</code>, never in the client
            bundle, never committed (AGENTS.md rule 2).
          </li>
          <li>
            <strong>Budget cap.</strong> Hard per-day spend/token ceiling
            enforced server-side before any call; hitting it returns an
            honest error, not a silent retry loop.
          </li>
          <li>
            <strong>MODEL labeling.</strong> Every model output renders with
            a MODEL provenance badge plus model name and timestamp — never
            presented as a live print or verified fact (rule 1).
          </li>
          <li>
            <strong>Audit.</strong> Each ASK writes an audit entry (who,
            when, prompt hash/length, model, cost) behind server-side auth,
            validation, and rate limiting (rule 3).
          </li>
          <li>
            <strong>No chat surface.</strong> ASK stays a single command in
            the palette — navigation, quick capture, and filters — not a
            conversation thread.
          </li>
        </ul>
        <p className="meta">
          Until then: 0 bots connected, 0 model calls made, $0 spent.{' '}
          <a href="#grok-lane-spec">Grok lane spec (this section)</a> ·{' '}
          <a
            href="https://github.com/ehreng/cave/blob/main/docs/collaboration.md"
            target="_blank"
            rel="noreferrer"
          >
            collaboration brief
          </a>{' '}
          — read-only status, no placeholder telemetry.
        </p>
      </section>
    </TerminalChrome>
  );
}
