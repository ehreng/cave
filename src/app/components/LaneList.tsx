/**
 * Counted hairline list. Each row is a name, a job, one status word,
 * a source or schedule line, and at most one action. The caller supplies
 * every word. This component does not invent a figure.
 */

export type LaneItem = {
  name: string;
  detail: string;
  status: string;
  meta?: string;
  href?: string;
  action?: string;
};

export default function LaneList({
  label,
  count,
  items,
  className,
}: {
  label: string;
  count: string;
  items: LaneItem[];
  className?: string;
}) {
  return (
    <section className={className ? `lane ${className}` : 'lane'} aria-label={label}>
      <header className="lane-head">
        <span>{label}</span>
        <span>{count}</span>
      </header>
      <ol className="lane-list">
        {items.map((item) => (
          <li key={item.name} className="lane-row">
            <span className="lane-name">{item.name}</span>
            <span className="lane-detail">{item.detail}</span>
            <span className="lane-mark" data-status={item.status}>
              {item.status}
            </span>
            {item.meta ? <span className="lane-meta">{item.meta}</span> : null}
            {item.href && item.action ? (
              <a className="lane-action" href={item.href}>
                {item.action}
              </a>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
