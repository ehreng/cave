import { redirect } from 'next/navigation';
import TerminalChrome, { headerStatusFromFeeds } from '@/app/components/TerminalChrome';
import ProvenanceBadge from '@/app/components/ProvenanceBadge';
import { SealLineComposer } from '@/app/components/LedgerForms';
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
} from '@/lib/ledger';
import { getCredentialsForUser, getUserById } from '@/lib/store';

export const dynamic = 'force-dynamic';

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
  const last = pins[0];

  return (
    <TerminalChrome
      active="sanctuary"
      username={user.username}
      passkeyCount={credentials.length}
      status={status}
      postureLines={[
        `signed in as ${user.username} · ${credentials.length} passkey${credentials.length === 1 ? '' : 's'}`,
        `save · pins ${pins.length} · notes ${notes.length} · entries ${prints.length} · lines ${lines.length}`,
        'this room counts the save, reads the last pin, and keeps a line',
      ]}
    >
      <section className="panel">
        <h2>SANCTUARY</h2>
        <p className="meta">
          This room counts what this passkey has stored, reads the last pin, and keeps a line you type.
          The line is not edited. It has no browser, no radio, and no messenger.
        </p>
        <p className="meta">
          Save · pins {pins.length} · notes {notes.length} · entries {prints.length} · sanctuary lines {lines.length} of{' '}
          {SEAL_LINE_CAP}. No score.
        </p>
        {last ? (
          <p className="meta">
            Last pin · {denver(last.pinnedAt)} · situation {last.payload.situation ? 'kept' : 'not kept'} · odds{' '}
            {last.payload.odds.status} · news {last.payload.news.status} · markets {last.payload.markets.status} ·
            Cave {last.payload.cave?.attached === false ? 'no model reading attached' : 'no model hand stored'} ·
            You {last.payload.you ? 'a line' : 'no line'}
          </p>
        ) : (
          <p className="meta">Last pin · none yet.</p>
        )}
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
      </section>
    </TerminalChrome>
  );
}
