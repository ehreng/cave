import { redirect } from 'next/navigation';
import TerminalChrome, { headerStatusFromFeeds } from '@/app/components/TerminalChrome';
import LaneList from '@/app/components/LaneList';
import { DeleteNote, NoteComposer } from '@/app/components/LedgerForms';
import { denver } from '@/app/components/denver';
import { getSession } from '@/lib/auth';
import { listNotes, NOTE_CAP } from '@/lib/ledger';
import { getCredentialsForUser, getUserById } from '@/lib/store';

export const dynamic = 'force-dynamic';

export default async function DeskPage() {
  const session = await getSession();
  if (!session) redirect('/');
  const user = await getUserById(session.userId);
  if (!user) redirect('/');

  const [credentials, status, notes] = await Promise.all([
    getCredentialsForUser(user.id),
    headerStatusFromFeeds(),
    listNotes(user.id),
  ]);

  return (
    <TerminalChrome
      active="desk"
      username={user.username}
      passkeyCount={credentials.length}
      status={status}
      postureLines={[
        `signed in as ${user.username} · ${credentials.length} passkey${credentials.length === 1 ? '' : 's'}`,
        `desk ${notes.length} note${notes.length === 1 ? '' : 's'} · cap 200`,
        'notes stay on this server and ride along in export',
      ]}
    >
      <section className="panel">
        <h2>DESK</h2>
        <p className="meta">
          Case notes for this passkey. Stored here. Included in export. An empty desk stays empty.
        </p>
        <NoteComposer />
        {notes.length === 0 ? (
          <LaneList
            label="Notes"
            count={`0 of ${NOTE_CAP}`}
            items={[
              {
                name: 'NOTE',
                detail: 'No case note is stored for this passkey.',
                status: 'EMPTY',
                meta: 'Empty is an acceptable state. The next one is yours.',
              },
            ]}
          />
        ) : (
          <ul className="vm-list">
            {notes.map((note) => (
              <li key={note.id} className="vm-item">
                <div className="vm-item-head">
                  <span className="vm-title">{note.title}</span>
                  <span className="meta">stored {denver(note.createdAt)}</span>
                  <DeleteNote id={note.id} />
                </div>
                <p className="vm-body">{note.body}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </TerminalChrome>
  );
}
