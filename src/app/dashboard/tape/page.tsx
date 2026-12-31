import { redirect } from 'next/navigation';
import TerminalChrome, { headerStatusFromFeeds } from '@/app/components/TerminalChrome';
import ProvenanceBadge from '@/app/components/ProvenanceBadge';
import LaneList from '@/app/components/LaneList';
import { PinControl } from '@/app/components/LedgerForms';
import { denver } from '@/app/components/denver';
import { getSession } from '@/lib/auth';
import { listTape, TAPE_CAP } from '@/lib/ledger';
import { getCredentialsForUser, getUserById } from '@/lib/store';

export const dynamic = 'force-dynamic';

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 2,
});

export default async function TapePage() {
  const session = await getSession();
  if (!session) redirect('/');
  const user = await getUserById(session.userId);
  if (!user) redirect('/');

  const [credentials, status, pins] = await Promise.all([
    getCredentialsForUser(user.id),
    headerStatusFromFeeds(),
    listTape(user.id),
  ]);

  return (
    <TerminalChrome
      active="tape"
      username={user.username}
      passkeyCount={credentials.length}
      status={status}
      postureLines={[
        `signed in as ${user.username} · ${credentials.length} passkey${credentials.length === 1 ? '' : 's'}`,
        `tape ${pins.length} pin${pins.length === 1 ? '' : 's'} · cap ${TAPE_CAP} · append-only`,
        'a pin copies the board Cave had · it is not edited afterward',
      ]}
    >
      <section className="panel">
        <h2>RECORD</h2>
        <p className="meta">
          Pin the board to keep the odds, headlines, and spot quotes Cave had just
          read, each with the status it carried. Sparklines are not kept. Pins are
          not edited. {pins.length} of {TAPE_CAP}.
        </p>
        <PinControl />
        {pins.length === 0 ? (
          <LaneList
            label="Pins"
            count={`0 of ${TAPE_CAP}`}
            items={[
              {
                name: 'PIN',
                detail: 'Nothing has been pinned.',
                status: 'EMPTY',
                meta: 'A pin copies the board Cave had. It is not edited afterward.',
              },
            ]}
          />
        ) : (
          <ol className="vm-list">
            {pins.map((pin) => (
              <li key={pin.id} className="vm-item">
                <div className="vm-item-head">
                  <span className="vm-title">Pinned {denver(pin.pinnedAt)}</span>
                </div>
                <p className="meta">
                  <ProvenanceBadge
                    status={pin.payload.odds.status}
                    source={pin.payload.odds.source}
                    asOf={denver(pin.payload.odds.asOf)}
                  />
                </p>
                <p className="meta">
                  <ProvenanceBadge
                    status={pin.payload.news.status}
                    source={pin.payload.news.source}
                    asOf={denver(pin.payload.news.asOf)}
                  />
                  {pin.payload.news.overflow > 0
                    ? ` · ${pin.payload.news.overflow} more headlines were not copied`
                    : ''}
                  {pin.payload.news.failedSources.length > 0
                    ? ` · failed ${pin.payload.news.failedSources.join(', ')}`
                    : ''}
                </p>
                <p className="meta">
                  <ProvenanceBadge
                    status={pin.payload.markets.status}
                    source={pin.payload.markets.source}
                    asOf={denver(pin.payload.markets.asOf)}
                  />
                </p>
                <details className="div-inspect">
                  <summary>Rows kept in this pin</summary>
                  {pin.payload.odds.rows.length === 0 ? (
                    <p className="meta">No odds rows in this pin.</p>
                  ) : (
                    <ul className="odds-list">
                      {pin.payload.odds.rows.map((row) => (
                        <li key={`${pin.id}-${row.question}`}>
                          <span>
                            {row.question} · {row.outcome}
                          </span>
                          <span className="odds-prob">
                            {row.probabilityPct.toFixed(1)}% · vol {usd.format(row.volume24hUsd)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {pin.payload.news.rows.length === 0 ? (
                    <p className="meta">No headlines in this pin.</p>
                  ) : (
                    <ul className="news-list">
                      {pin.payload.news.rows.map((row) => (
                        <li key={`${pin.id}-${row.source}-${row.title}`}>
                          {row.title} · {row.source}
                          {row.publishedAt ? ` · ${denver(row.publishedAt)}` : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                  {pin.payload.markets.rows.length === 0 ? (
                    <p className="meta">No spot quotes in this pin.</p>
                  ) : (
                    <ul className="vm-list">
                      {pin.payload.markets.rows.map((row) => (
                        <li key={`${pin.id}-${row.pair}`}>
                          {row.label} · {usd.format(row.priceUsd)}
                          {row.change24hPct === null
                            ? ' · day change unavailable'
                            : ` · ${row.change24hPct >= 0 ? '+' : ''}${row.change24hPct.toFixed(2)}%`}
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
              </li>
            ))}
          </ol>
        )}
      </section>
    </TerminalChrome>
  );
}
