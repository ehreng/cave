import { redirect } from 'next/navigation';
import TerminalChrome, { headerStatusFromFeeds } from '@/app/components/TerminalChrome';
import LaneList from '@/app/components/LaneList';
import { DeletePrint, PrintComposer } from '@/app/components/LedgerForms';
import { denver } from '@/app/components/denver';
import { getSession } from '@/lib/auth';
import { listPrints, PRINT_CAP } from '@/lib/ledger';
import { getCredentialsForUser, getUserById } from '@/lib/store';

export const dynamic = 'force-dynamic';

export default async function PrintsPage() {
  const session = await getSession();
  if (!session) redirect('/');
  const user = await getUserById(session.userId);
  if (!user) redirect('/');

  const [credentials, status, prints] = await Promise.all([
    getCredentialsForUser(user.id),
    headerStatusFromFeeds(),
    listPrints(user.id),
  ]);

  return (
    <TerminalChrome
      active="prints"
      username={user.username}
      passkeyCount={credentials.length}
      status={status}
      postureLines={[
        `signed in as ${user.username} · ${credentials.length} passkey${credentials.length === 1 ? '' : 's'}`,
        `prints ${prints.length} · cap 500 · USER size, no score`,
        'a print is the number you typed, not a grade of the wallet',
      ]}
    >
      <section className="panel">
        <h2>ENTRIES</h2>
        <p className="meta">
          Wallet rows you enter. The size is yours and is labeled USER. Cave does not
          store a quality score, and this table has no column for one.
        </p>
        <PrintComposer />
        {prints.length === 0 ? (
          <LaneList
            label="Entries"
            count={`0 of ${PRINT_CAP}`}
            items={[
              {
                name: 'PRINT',
                detail: 'No wallet row is stored.',
                status: 'EMPTY',
                meta: 'Size and time, when you type them. No score column.',
              },
            ]}
          />
        ) : (
          <div className="vm-scroll">
            <table className="vm-table">
              <thead>
                <tr>
                  <th>Observed · USER</th>
                  <th>Stored</th>
                  <th>Label</th>
                  <th>Market</th>
                  <th>Side</th>
                  <th className="vm-num">Size · USER</th>
                  <th>Unit</th>
                  <th>Note</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {prints.map((row) => (
                  <tr key={row.id}>
                    <td>{denver(row.observedAt)}</td>
                    <td>{denver(row.createdAt)}</td>
                    <td>{row.label}</td>
                    <td>{row.market}</td>
                    <td>{row.side}</td>
                    <td className="vm-num">{row.size}</td>
                    <td>{row.unit}</td>
                    <td>{row.note || '—'}</td>
                    <td>
                      <DeletePrint id={row.id} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </TerminalChrome>
  );
}
