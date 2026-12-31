import Link from 'next/link';
import { redirect } from 'next/navigation';
import TerminalChrome, { headerStatusFromFeeds } from '@/app/components/TerminalChrome';
import ProvenanceBadge from '@/app/components/ProvenanceBadge';
import LaneList from '@/app/components/LaneList';
import { PinControl } from '@/app/components/LedgerForms';
import { denver } from '@/app/components/denver';
import { getSession } from '@/lib/auth';
import { listTape, TAPE_CAP, type TapePin, type TapeSpaceReading } from '@/lib/ledger';
import { getCredentialsForUser, getUserById } from '@/lib/store';

export const dynamic = 'force-dynamic';

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 2,
});

function scalePair(n: number | null, text: string | null): string {
  if (n === null) return '—';
  return text ? `${n} ${text}` : String(n);
}

function spaceLine(reading: TapeSpaceReading): string {
  return `R ${scalePair(reading.radio, reading.radioText)} · S ${scalePair(reading.solar, reading.solarText)} · G ${scalePair(reading.geomagnetic, reading.geomagneticText)} · Kp ${reading.kp === null ? '—' : reading.kp}`;
}

function PinCard({ pin }: { pin: TapePin }) {
  const { payload } = pin;
  const situation = payload.situation;
  const sw = situation?.space.reading;
  return (
    <li className="vm-item">
      <div className="vm-item-head">
        <span className="vm-title">Pinned {denver(pin.pinnedAt)}</span>
      </div>
      <p className="meta">{payload.you ? `You · ${payload.you.line}` : 'You · no line on this pin.'}</p>
      <p className="meta">
        {payload.cave?.attached === false
          ? 'Cave · no model reading attached. A model reading stays labeled MODEL and is not filed as a source.'
          : 'Cave · no model hand was stored with this pin.'}
      </p>
      {situation ? (
        <>
          <p className="meta">
            <ProvenanceBadge
              status={situation.ground.status}
              source={situation.ground.source}
              asOf={denver(situation.ground.asOf)}
            />
            {situation.ground.status === 'OFFLINE'
              ? ' Ground and sky were not fetched.'
              : ` USGS ${situation.ground.counts.quakes} · NWS Utah ${situation.ground.counts.utahAlerts} · US severe ${situation.ground.counts.nationalSevere}`}
            {situation.ground.failedSources.length > 0 && situation.ground.status !== 'OFFLINE'
              ? ` · failed ${situation.ground.failedSources.join(', ')}`
              : ''}
            {situation.ground.omitted > 0 ? ` · ${situation.ground.omitted} more hazards were not copied` : ''}
          </p>
          <p className="meta">
            <ProvenanceBadge
              status={situation.space.status}
              source={situation.space.source}
              asOf={denver(situation.space.asOf)}
            />
            {situation.space.status === 'OFFLINE' || !sw ? ' Space weather was not fetched.' : ` ${spaceLine(sw)}`}
          </p>
          <p className="meta">
            <ProvenanceBadge
              status={situation.wires.status}
              source={situation.wires.source}
              asOf={denver(situation.wires.asOf)}
            />
            {situation.wires.omitted > 0 ? ` · ${situation.wires.omitted} more headlines were not copied into this cut` : ''}
            {situation.wires.failedSources.length > 0 ? ` · failed ${situation.wires.failedSources.join(', ')}` : ''}
          </p>
        </>
      ) : (
        <p className="meta">Situation · ground, space, and wires were not kept on this pin.</p>
      )}
      <p className="meta">
        <ProvenanceBadge
          status={payload.odds.status}
          source={payload.odds.source}
          asOf={denver(payload.odds.asOf)}
        />
      </p>
      <p className="meta">
        <ProvenanceBadge
          status={payload.news.status}
          source={payload.news.source}
          asOf={denver(payload.news.asOf)}
        />
        {payload.news.overflow > 0 ? ` · ${payload.news.overflow} more headlines were not copied` : ''}
        {payload.news.failedSources.length > 0 ? ` · failed ${payload.news.failedSources.join(', ')}` : ''}
      </p>
      <p className="meta">
        <ProvenanceBadge
          status={payload.markets.status}
          source={payload.markets.source}
          asOf={denver(payload.markets.asOf)}
        />
      </p>
      <details className="div-inspect">
        <summary>Rows kept in this pin</summary>
        {situation && sw && situation.space.status !== 'OFFLINE' ? (
          <p className="meta">
            {sw.forecastGeomagnetic !== null
              ? `Forecast G ${sw.forecastGeomagnetic}${sw.forecastText ? ` ${sw.forecastText}` : ''}${sw.forecastDate ? ` · ${sw.forecastDate}` : ''}. `
              : ''}
            {sw.alertLine ? `${sw.alertCode ?? '—'} · ${denver(sw.alertIssued)} · ${sw.alertLine}` : ''}
          </p>
        ) : null}
        {situation && situation.ground.status !== 'OFFLINE' ? (
          situation.ground.rows.length === 0 ? (
            <p className="meta">No hazard rows in this pin.</p>
          ) : (
            <ul className="news-list">
              {situation.ground.rows.map((row) => (
                <li key={`${pin.id}-g-${row.id}`}>
                  {row.severityLabel} · {row.title} · {row.place} · {row.source} · {denver(row.time)}
                </li>
              ))}
            </ul>
          )
        ) : null}
        {situation ? <p className="meta">Situation wires, the house cut.</p> : null}
        {situation && situation.wires.rows.length === 0 ? (
          <p className="meta">No wire rows in this cut.</p>
        ) : situation ? (
          <ul className="news-list">
            {situation.wires.rows.map((row) => (
              <li key={`${pin.id}-w-${row.source}-${row.title}`}>
                {row.link ? (
                  <a href={row.link} target="_blank" rel="noopener noreferrer">
                    {row.title}
                  </a>
                ) : (
                  row.title
                )}
                {' · '}
                {row.source}
                {row.publishedAt ? ` · ${denver(row.publishedAt)}` : ''}
              </li>
            ))}
          </ul>
        ) : null}
        {payload.odds.rows.length === 0 ? (
          <p className="meta">No odds rows in this pin.</p>
        ) : (
          <ul className="odds-list">
            {payload.odds.rows.map((row) => (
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
        <p className="meta">Board headlines.</p>
        {payload.news.rows.length === 0 ? (
          <p className="meta">No headlines in this pin.</p>
        ) : (
          <ul className="news-list">
            {payload.news.rows.map((row) => (
              <li key={`${pin.id}-${row.source}-${row.title}`}>
                {row.title} · {row.source}
                {row.publishedAt ? ` · ${denver(row.publishedAt)}` : ''}
              </li>
            ))}
          </ul>
        )}
        {payload.markets.rows.length === 0 ? (
          <p className="meta">No spot quotes in this pin.</p>
        ) : (
          <ul className="vm-list">
            {payload.markets.rows.map((row) => (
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
  );
}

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
        'a pin freezes source feeds, attaches no model reading, and keeps your line if you typed one',
      ]}
    >
      <section className="panel">
        <h2>RECORD</h2>
        <p className="meta">
          Pin the board to freeze the odds, headlines, spot quotes, and the situation
          Cave had just read. Each source keeps the status it carried. No model reading
          is attached. The line you type is kept with the pin and is not edited.{' '}
          {pins.length} of {TAPE_CAP}.{' '}
          <Link href="/dashboard/sanctuary">Sanctuary</Link> counts this save, reads the last pin, and keeps a line.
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
                meta: 'A pin freezes source feeds. It does not attach a model reading. Your line is optional.',
              },
            ]}
          />
        ) : (
          <ol className="vm-list">
            {pins.map((pin) => (
              <PinCard key={pin.id} pin={pin} />
            ))}
          </ol>
        )}
      </section>
    </TerminalChrome>
  );
}
