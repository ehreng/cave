import { redirect } from 'next/navigation';
import TerminalChrome, { headerStatusFromFeeds } from '@/app/components/TerminalChrome';
import ProvenanceBadge from '@/app/components/ProvenanceBadge';
import { CutControls, SealLineComposer } from '@/app/components/LedgerForms';
import { denver } from '@/app/components/denver';
import { getSession } from '@/lib/auth';
import {
  SEAL_LINE_CAP,
  listCuts,
  listDecisions,
  listNotes,
  listPrints,
  listSealLines,
  listTape,
  type EvolutionCut,
  type EvolutionDecision,
} from '@/lib/ledger';
import { SEALS } from '@/lib/seals';
import { getCredentialsForUser, getUserById } from '@/lib/store';

export const dynamic = 'force-dynamic';

function acceptedIds(cuts: EvolutionCut[], decisions: EvolutionDecision[]): Set<string> {
  const accepted = new Set(decisions.filter((row) => row.decision === 'accept').map((row) => row.cutId));
  return new Set(cuts.filter((cut) => accepted.has(cut.id)).map((cut) => cut.sealId));
}

export default async function SanctuaryPage() {
  const session = await getSession();
  if (!session) redirect('/');
  const user = await getUserById(session.userId);
  if (!user) redirect('/');

  const [credentials, status, cuts, decisions, lines, notes, prints, pins] = await Promise.all([
    getCredentialsForUser(user.id),
    headerStatusFromFeeds(),
    listCuts(user.id),
    listDecisions(user.id),
    listSealLines(user.id),
    listNotes(user.id),
    listPrints(user.id),
    listTape(user.id),
  ]);

  const decisionByCut = new Map(decisions.map((row) => [row.cutId, row]));
  const pending = cuts.find((cut) => !decisionByCut.has(cut.id));
  const open = acceptedIds(cuts, decisions);
  const last = pins[0];

  return (
    <TerminalChrome
      active="sanctuary"
      username={user.username}
      passkeyCount={credentials.length}
      status={status}
      postureLines={[
        `signed in as ${user.username} · ${credentials.length} passkey${credentials.length === 1 ? '' : 's'}`,
        `sanctuary ${cuts.length} cut${cuts.length === 1 ? '' : 's'} · ${lines.length} line${lines.length === 1 ? '' : 's'}`,
        'a cut is MODEL · accepting opens a sealed feature · nothing here deploys',
      ]}
    >
      <section className="panel">
        <h2>SANCTUARY</h2>
        <p className="meta">
          Closed save for this passkey. This room reads what is already stored here.
          It has no browser, no radio, and no messenger. A cut comes from the sealed
          list that shipped with this build. Accepting it opens the next feature.
          Holding leaves it closed. The proposal is not edited, and nothing here deploys.
        </p>
        <CutControls hasPending={Boolean(pending)} />
        {pending ? (
          <article className="vm-item">
            <p className="meta">
              <ProvenanceBadge status="MODEL" source="Cave seals" asOf={denver(pending.createdAt)} />
            </p>
            <p className="vm-title">{pending.title}</p>
            <p className="meta">{pending.body}</p>
          </article>
        ) : (
          <p className="meta">
            {cuts.length >= SEALS.length
              ? 'The sealed list in this build is complete. The next feature is not invented in this room.'
              : 'No cut is waiting. Propose the next one.'}
          </p>
        )}
        {cuts.length > 0 ? (
          <ol className="vm-list">
            {cuts.map((cut) => {
              const decision = decisionByCut.get(cut.id);
              return (
                <li key={cut.id} className="vm-item">
                  <div className="vm-item-head">
                    <span className="vm-title">{cut.title}</span>
                  </div>
                  <p className="meta">
                    <ProvenanceBadge status="MODEL" source="Cave seals" asOf={denver(cut.createdAt)} />
                  </p>
                  <p className="meta">{cut.body}</p>
                  <p className="meta">
                    {decision
                      ? `You · ${decision.decision === 'accept' ? 'accepted' : 'held'} · ${denver(decision.createdAt)}`
                      : 'You · no decision on this cut yet.'}
                  </p>
                </li>
              );
            })}
          </ol>
        ) : null}

        {open.has('digest') ? (
          <p className="meta">
            Save · pins {pins.length} · notes {notes.length} · entries{' '}
            {prints.length} · cuts {cuts.length} · sanctuary lines {lines.length} of {SEAL_LINE_CAP}. No score.
          </p>
        ) : null}

        {open.has('witness') ? (
          last ? (
            <p className="meta">
              Last pin · {denver(last.pinnedAt)} · situation {last.payload.situation ? 'kept' : 'not kept'} · odds{' '}
              {last.payload.odds.status} · news {last.payload.news.status} · markets {last.payload.markets.status} ·
              Cave {last.payload.cave?.attached === false ? 'no model reading attached' : 'no model hand stored'} ·
              You {last.payload.you ? 'a line' : 'no line'}
            </p>
          ) : (
            <p className="meta">Last pin · none yet.</p>
          )
        ) : null}

        {open.has('line') ? (
          <>
            <SealLineComposer />
            {lines.length === 0 ? (
              <p className="meta">No sanctuary line yet.</p>
            ) : (
              <ul className="vm-list">
                {lines.map((line) => (
                  <li key={line.id}>
                    You · {line.body} · {denver(line.createdAt)}
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}

        {open.has('close') ? (
          <p className="meta">
            This build’s sealed list is closed. A later build can append a seal. It cannot rewrite a cut already stored.
          </p>
        ) : null}
      </section>
    </TerminalChrome>
  );
}
