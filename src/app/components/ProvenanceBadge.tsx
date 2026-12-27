/**
 * Provenance badge — presentational server component.
 *
 * Every panel value in Cave carries a status label
 * (LIVE / CACHED / OFFLINE / MODEL) plus an as_of timestamp.
 * When no source is connected, as_of renders as "—".
 * No client clock: as_of is supplied by the server data layer,
 * so there is no hydration risk. See AGENTS.md golden rule 1.
 */
export type ProvenanceStatus =
  | 'LIVE'
  | 'CACHED'
  | 'STALE'
  | 'OFFLINE'
  | 'MODEL'
  | 'UNAVAILABLE';

export default function ProvenanceBadge({
  status,
  asOf,
  source,
}: {
  status: ProvenanceStatus;
  /** ISO timestamp from the server data layer, or null when no source. */
  asOf?: string | null;
  source?: string;
}) {
  // MODEL is visually unmistakable vs a live print: filled violet pill,
  // never the green LIVE treatment. Inference must not read as tape.
  const cls =
    status === 'LIVE'
      ? 'tag tag-live'
      : status === 'MODEL'
        ? 'tag tag-model'
        : status === 'STALE'
          ? 'tag tag-stale'
          : 'tag';
  return (
    <span className={cls}>
      {status}
      {source ? ` · ${source}` : ''} · as_of {asOf ?? '—'}
    </span>
  );
}
