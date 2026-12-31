import ProvenanceBadge from './ProvenanceBadge';
import { getResilience, getSpaceWeather } from '@/lib/feeds';

/**
 * RESILIENCE / SHTF rail — server component.
 * Dense scannable rows from USGS + NWS via getResilience(); every row
 * carries source + event time, panel carries status/source/as_of.
 * Empty-but-fetched renders as an honest all-clear with counts;
 * fetch failure renders OFFLINE. No invented posture.
 */

const timeFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Denver',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZoneName: 'short',
});

function fmt(iso: string | null): string {
  return iso ? timeFmt.format(new Date(iso)) : '—';
}

export default async function ResilienceRail() {
  const [feed, space] = await Promise.all([getResilience(), getSpaceWeather()]);
  const { items, failedSources, counts } = feed.data;
  const sw = space.data;
  return (
    <aside className="panel area-rail rr-panel" id="panel-rail" aria-label="Resilience">
      <h2>
        RESILIENCE / SHTF{' '}
        <ProvenanceBadge
          status={feed.status}
          source={feed.source}
          asOf={feed.asOf ? fmt(feed.asOf) : null}
        />
      </h2>
      <div className="meta rr-counts num">
        UT alerts {counts.utahAlerts} · US Severe+ {counts.nationalSevere} ·
        quakes M4.5+/sig {counts.quakes}
        {failedSources.length > 0 && feed.status !== 'OFFLINE'
          ? ` · down: ${failedSources.join(', ')}`
          : ''}
      </div>
      <div className="meta rr-counts num">
        SPACE{' '}
        <ProvenanceBadge
          status={space.status}
          source={space.source}
          asOf={space.asOf ? fmt(space.asOf) : null}
        />
        {space.status === 'OFFLINE'
          ? ' NOAA SWPC fetch failed.'
          : ` R ${sw.radio ?? '—'} ${sw.radioText ?? ''} · S ${sw.solar ?? '—'} ${sw.solarText ?? ''} · G ${sw.geomagnetic ?? '—'} ${sw.geomagneticText ?? ''} · Kp ${sw.kp ?? '—'}`}
        {sw.forecastGeomagnetic !== null
          ? ` · forecast G ${sw.forecastGeomagnetic}${sw.forecastDate ? ` ${sw.forecastDate}` : ''}`
          : ''}
        {sw.alertLine ? ` · ${sw.alertCode ?? 'msg'} ${sw.alertLine}` : ''}
      </div>
      {feed.status === 'OFFLINE' ? (
        <p className="meta rr-offline">
          Resilience fetch failed ({failedSources.join(', ')}). Nothing here
          is a live hazard picture.
        </p>
      ) : items.length === 0 ? (
        <p className="meta rr-empty">
          No Utah alerts, no national Severe/Extreme alerts, and no
          significant or M4.5+ quakes in the current feeds. Empty is the
          fetched answer, not a placeholder.
        </p>
      ) : (
        <ul className="rr-list">
          {items.map((item) => (
            <li
              key={item.id}
              className={`rr-row rr-${item.kind}${item.scope === 'Utah' ? ' rr-utah' : ''}`}
            >
              <span className="rr-sev num">{item.severityLabel}</span>
              <a
                className="rr-title"
                href={item.link}
                target="_blank"
                rel="noopener noreferrer"
              >
                {item.title}
              </a>
              <span className="meta rr-meta num">
                {item.place} · {item.source} · {fmt(item.time)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
