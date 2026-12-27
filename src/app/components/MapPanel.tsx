import ProvenanceBadge from './ProvenanceBadge';
import { getMapEvents, type ResilienceItem } from '@/lib/feeds';

/**
 * MAP panel — server component, no third-party tiles, no inline SVG
 * geometry, no client JS. A CSS lattice of region cells whose counts
 * and worst-severity labels are derived from the fetched USGS/NWS
 * events (getMapEvents), plus the dense marker list itself with
 * coords/area, magnitude/severity, time, and source. Region bucketing
 * uses fetched coordinates when present (quake epicenter / alert
 * polygon centroid); coord-less alerts bucket by scope. OFFLINE and
 * empty states are honest: zero cells claim nothing.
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

const REGIONS = [
  'UTAH',
  'US WEST',
  'US CENTRAL',
  'US EAST',
  'AK/HI',
  'GLOBAL',
] as const;
type Region = (typeof REGIONS)[number];

function regionOf(item: ResilienceItem): Region {
  if (item.scope === 'Utah') return 'UTAH';
  const { lat, lon } = item;
  if (lat === null || lon === null) {
    return item.kind === 'alert' ? 'US CENTRAL' : 'GLOBAL';
  }
  const inUs = lat >= 18 && lat <= 72 && lon >= -172 && lon <= -66;
  if (!inUs) return 'GLOBAL';
  if (lat >= 51 || lon <= -155) return 'AK/HI';
  if (lat >= 36.9 && lat <= 42.1 && lon >= -114.1 && lon <= -108.9) {
    return 'UTAH';
  }
  if (lon < -104) return 'US WEST';
  if (lon < -87) return 'US CENTRAL';
  return 'US EAST';
}

function worstLabel(items: ResilienceItem[]): string {
  let worst = '';
  let worstRank = -1;
  for (const i of items) {
    const rank =
      i.magnitude !== null
        ? i.magnitude
        : i.severityLabel.startsWith('Extreme')
          ? 9
          : i.severityLabel.startsWith('Severe')
            ? 7
            : 4;
    if (rank > worstRank) {
      worstRank = rank;
      worst = i.severityLabel;
    }
  }
  return worst;
}

export default async function MapPanel() {
  const feed = await getMapEvents();
  const { items, failedSources, counts } = feed.data;
  const byRegion = new Map<Region, ResilienceItem[]>();
  for (const item of items) {
    const r = regionOf(item);
    byRegion.set(r, [...(byRegion.get(r) ?? []), item]);
  }
  // Active regions first (count desc, then worst severity), quiet last.
  // Exact counts + last_ok below do the talking — no decorative color.
  const rankOf = (cell: ResilienceItem[]) =>
    cell.reduce(
      (max, i) =>
        Math.max(
          max,
          i.magnitude ??
            (i.severityLabel.startsWith('Extreme')
              ? 9
              : i.severityLabel.startsWith('Severe')
                ? 7
                : 4),
        ),
      0,
    );
  const sortedRegions = [...REGIONS].sort((a, b) => {
    const ca = byRegion.get(a) ?? [];
    const cb = byRegion.get(b) ?? [];
    return cb.length - ca.length || rankOf(cb) - rankOf(ca);
  });
  return (
    <section className="panel area-map mp-panel" aria-label="Map">
      <h2>
        MAP{' '}
        <ProvenanceBadge
          status={feed.status}
          source={feed.source}
          asOf={feed.asOf ? fmt(feed.asOf) : null}
        />
      </h2>
      {feed.status === 'OFFLINE' ? (
        <p className="meta mp-offline">
          Event fetch failed ({failedSources.join(', ')}). No markers shown;
          an empty map here means no data, not no hazards.
        </p>
      ) : (
        <>
          <div className="mp-grid" role="list" aria-label="Events by region">
            {sortedRegions.map((region) => {
              const cell = byRegion.get(region) ?? [];
              return (
                <div
                  key={region}
                  role="listitem"
                  className={`mp-cell${cell.length > 0 ? ' mp-cell-hot' : ''}`}
                >
                  <span className="mp-region">{region}</span>
                  <span className="mp-count num">{cell.length}</span>
                  <span className="meta mp-worst num">
                    {cell.length > 0 ? worstLabel(cell) : '—'}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="meta mp-counts num">
            shown {items.length} · UT alerts {counts.utahAlerts} · US
            Severe+ {counts.nationalSevere} · quakes {counts.quakes} ·
            last_ok {fmt(feed.asOf)}
            {failedSources.length > 0
              ? ` · down: ${failedSources.join(', ')}`
              : ''}
          </div>
          {items.length === 0 ? (
            <p className="meta mp-empty">
              No events in current USGS/NWS feeds. Cells read zero because
              the fetch returned zero.
            </p>
          ) : (
            <ul className="mp-list">
              {items.map((item) => (
                <li key={item.id} className={`mp-row mp-${item.kind}`}>
                  <span className="mp-sev num">{item.severityLabel}</span>
                  <a
                    className="mp-title"
                    href={item.link}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {item.title}
                  </a>
                  <span className="meta mp-meta num">
                    {item.lat !== null && item.lon !== null
                      ? `${item.lat.toFixed(2)}, ${item.lon.toFixed(2)} · `
                      : ''}
                    {item.place} · {regionOf(item)} · {item.source} ·{' '}
                    {fmt(item.time)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
