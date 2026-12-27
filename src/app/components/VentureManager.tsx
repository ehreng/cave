'use client';

import { useRef, useState, useTransition, type FormEvent } from 'react';
import {
  addPosition,
  addWatchlist,
  createThesis,
  deletePosition,
  deleteThesis,
  removeWatchlist,
  updatePosition,
  updateThesis,
  type ActionResult,
} from '@/lib/actions';
import type {
  CaveAuditEntry,
  CavePosition,
  CaveThesis,
  CaveWatchlistEntry,
  PortfolioSummary,
} from '@/lib/store';

export interface VentureManagerProps {
  thesis: CaveThesis[];
  watchlist: CaveWatchlistEntry[];
  positions: CavePosition[];
  audit: CaveAuditEntry[];
  portfolio: PortfolioSummary;
}

function fmtDate(iso: string): string {
  return `${iso.replace('T', ' ').slice(0, 16)} UTC`;
}

function fmtQty(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: 8 });
}

function fmtCost(value: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

function num(form: FormData, name: string): number {
  return Number(text(form, name));
}

function ThesisFields({ thesis }: { thesis?: CaveThesis }) {
  return (
    <>
      <label className="vm-field">
        <span className="meta">Title</span>
        <input
          className="vm-input"
          name="title"
          required
          maxLength={200}
          defaultValue={thesis?.title ?? ''}
          placeholder="Thesis title"
        />
      </label>
      <label className="vm-field">
        <span className="meta">Body</span>
        <textarea
          className="vm-textarea"
          name="body"
          rows={4}
          maxLength={5000}
          defaultValue={thesis?.body ?? ''}
          placeholder="Why, what would change your mind, what to watch…"
        />
      </label>
      <label className="vm-field">
        <span className="meta">Conviction (1–5)</span>
        <input
          className="vm-input"
          name="conviction"
          type="number"
          min={1}
          max={5}
          step={1}
          required
          defaultValue={thesis?.conviction ?? 3}
        />
      </label>
      <label className="vm-field">
        <span className="meta">Horizon</span>
        <input
          className="vm-input"
          name="horizon"
          maxLength={100}
          defaultValue={thesis?.horizon ?? ''}
          placeholder="e.g. 2027, 5y, until catalyst"
        />
      </label>
    </>
  );
}

function PositionFields({ position }: { position?: CavePosition }) {
  return (
    <>
      <label className="vm-field">
        <span className="meta">Symbol</span>
        <input
          className="vm-input"
          name="symbol"
          required
          maxLength={12}
          autoCapitalize="characters"
          spellCheck={false}
          defaultValue={position?.symbol ?? ''}
          placeholder="AAPL"
        />
      </label>
      <label className="vm-field">
        <span className="meta">Quantity</span>
        <input
          className="vm-input"
          name="quantity"
          type="number"
          min={0}
          step="any"
          required
          defaultValue={position?.quantity ?? ''}
        />
      </label>
      <label className="vm-field">
        <span className="meta">Cost basis / unit</span>
        <input
          className="vm-input"
          name="costBasis"
          type="number"
          min={0}
          step="any"
          required
          defaultValue={position?.costBasis ?? ''}
        />
      </label>
      <label className="vm-field">
        <span className="meta">Note</span>
        <input
          className="vm-input"
          name="note"
          maxLength={1000}
          defaultValue={position?.note ?? ''}
        />
      </label>
    </>
  );
}

export function VentureManager({
  thesis,
  watchlist,
  positions,
  audit,
  portfolio,
}: VentureManagerProps) {
  const [pending, startTransition] = useTransition();
  // Messages are in-memory only: they clear on reload, on dismiss, and
  // when the next action starts. Nothing is persisted client-side.
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // One idempotency key per create form; rotated after a successful
  // save so a deliberate second identical entry still works, while a
  // double-submit/retry of the same attempt cannot write twice.
  const thesisKeyRef = useRef<string | null>(null);
  const positionKeyRef = useRef<string | null>(null);
  const watchKeyRef = useRef<string | null>(null);
  const keyFor = (ref: { current: string | null }) =>
    (ref.current ??= crypto.randomUUID());
  const [editingThesisId, setEditingThesisId] = useState<string | null>(null);
  const [editingPositionId, setEditingPositionId] = useState<string | null>(null);
  const editingPosition = positions.find((p) => p.id === editingPositionId) ?? null;
  const visibleAudit = audit.slice(0, 25);

  function run(
    action: () => Promise<ActionResult>,
    onOk?: () => void,
    okMessage = 'Saved.',
  ) {
    if (pending) return; // double-submit guard (buttons also disable)
    setError('');
    setNotice('');
    startTransition(async () => {
      const result = await action();
      if ('error' in result) {
        setError(result.error);
      } else {
        setNotice(okMessage);
        onOk?.();
      }
    });
  }

  function submitThesis(event: FormEvent<HTMLFormElement>, id?: string) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    const input = {
      title: text(form, 'title'),
      body: text(form, 'body'),
      conviction: num(form, 'conviction'),
      horizon: text(form, 'horizon'),
    };
    if (id) {
      run(() => updateThesis(id, input), () => setEditingThesisId(null));
    } else {
      run(
        () => createThesis(input, keyFor(thesisKeyRef)),
        () => {
          thesisKeyRef.current = null;
          formEl.reset();
        },
        'Thesis saved.',
      );
    }
  }

  function submitWatchlist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    const input = {
      symbol: text(form, 'symbol'),
      label: text(form, 'label'),
      note: text(form, 'note'),
    };
    run(
      () => addWatchlist(input, keyFor(watchKeyRef)),
      () => {
        watchKeyRef.current = null;
        formEl.reset();
      },
      'Watchlist updated.',
    );
  }

  function submitPosition(event: FormEvent<HTMLFormElement>, id?: string) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    const input = {
      symbol: text(form, 'symbol'),
      quantity: num(form, 'quantity'),
      costBasis: num(form, 'costBasis'),
      note: text(form, 'note'),
    };
    if (id) {
      run(() => updatePosition(id, input), () => setEditingPositionId(null));
    } else {
      run(
        () => addPosition(input, keyFor(positionKeyRef)),
        () => {
          positionKeyRef.current = null;
          formEl.reset();
        },
        'Position saved.',
      );
    }
  }

  return (
    <div className="vm-wrap">
      <div className="vm-section-head">
        <span className="meta">Your venture data — stored per account, exportable any time.</span>
        <a className="vm-export" href="/api/export">
          Download JSON export
        </a>
      </div>
      {error && (
        <div className="vm-error" role="alert">
          {error}{' '}
          <button type="button" className="vm-btn" onClick={() => setError('')}>
            Dismiss
          </button>
        </div>
      )}
      {notice && (
        <div className="vm-notice" role="status">
          {notice}{' '}
          <button type="button" className="vm-btn" onClick={() => setNotice('')}>
            Dismiss
          </button>
        </div>
      )}

      <section className="panel">
        <h2>THESES</h2>
        {thesis.length === 0 ? (
          <p className="meta">No theses yet. Write the first one below.</p>
        ) : (
          <ul className="vm-list">
            {thesis.map((item) => (
              <li className="vm-item" key={item.id}>
                {editingThesisId === item.id ? (
                  <form
                    className="vm-form"
                    key={item.id}
                    onSubmit={(event) => submitThesis(event, item.id)}
                  >
                    <ThesisFields thesis={item} />
                    <div className="vm-actions">
                      <button className="vm-btn" type="submit" disabled={pending}>
                        Save thesis
                      </button>
                      <button
                        className="vm-btn"
                        type="button"
                        disabled={pending}
                        onClick={() => setEditingThesisId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="vm-item-head">
                      <span className="vm-title">{item.title}</span>
                      <span className="tag">conviction {item.conviction}/5</span>
                      {item.horizon && <span className="tag">{item.horizon}</span>}
                    </div>
                    {item.body && <p className="vm-body">{item.body}</p>}
                    <div className="meta">
                      updated {fmtDate(item.updatedAt)} · created {fmtDate(item.createdAt)}
                    </div>
                    <div className="vm-actions">
                      <button
                        className="vm-btn"
                        type="button"
                        disabled={pending}
                        onClick={() => setEditingThesisId(item.id)}
                      >
                        Edit
                      </button>
                      <button
                        className="vm-btn vm-btn-danger"
                        type="button"
                        disabled={pending}
                        onClick={() => run(() => deleteThesis(item.id))}
                      >
                        Delete
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        <form className="vm-form" onSubmit={(event) => submitThesis(event)}>
          <ThesisFields />
          <div className="vm-actions">
            <button className="vm-btn" type="submit" disabled={pending}>
              Add thesis
            </button>
          </div>
        </form>
      </section>

      <section className="panel">
        <h2>WATCHLIST</h2>
        {watchlist.length === 0 ? (
          <p className="meta">Watchlist is empty.</p>
        ) : (
          <ul className="vm-list">
            {watchlist.map((entry) => (
              <li className="vm-item" key={entry.id}>
                <div className="vm-item-head">
                  <span className="vm-title">{entry.symbol}</span>
                  {entry.label && <span className="tag">{entry.label}</span>}
                </div>
                {entry.note && <p className="vm-body">{entry.note}</p>}
                <div className="meta">added {fmtDate(entry.createdAt)}</div>
                <div className="vm-actions">
                  <button
                    className="vm-btn vm-btn-danger"
                    type="button"
                    disabled={pending}
                    onClick={() => run(() => removeWatchlist(entry.id))}
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <form className="vm-form" onSubmit={submitWatchlist}>
          <label className="vm-field">
            <span className="meta">Symbol</span>
            <input
              className="vm-input"
              name="symbol"
              required
              maxLength={12}
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="AAPL"
            />
          </label>
          <label className="vm-field">
            <span className="meta">Label</span>
            <input className="vm-input" name="label" maxLength={100} />
          </label>
          <label className="vm-field">
            <span className="meta">Note</span>
            <input className="vm-input" name="note" maxLength={1000} />
          </label>
          <div className="vm-actions">
            <button className="vm-btn" type="submit" disabled={pending}>
              Add to watchlist
            </button>
          </div>
        </form>
      </section>

      <section className="panel">
        <h2>POSITIONS</h2>
        <p className="meta">
          Cost basis only, as entered. Live valuation unavailable — no price
          feed is wired to positions. <span className="tag">OFFLINE</span>
        </p>
        {positions.length === 0 ? (
          <p className="meta">No positions yet.</p>
        ) : (
          <table className="vm-table">
            <thead>
              <tr>
                <th>Symbol</th>
                <th className="vm-num">Quantity</th>
                <th className="vm-num">Cost / unit</th>
                <th className="vm-num">Cost basis</th>
                <th>Note</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {positions.map((position) => (
                <tr key={position.id}>
                  <td>{position.symbol}</td>
                  <td className="vm-num">{fmtQty(position.quantity)}</td>
                  <td className="vm-num">{fmtCost(position.costBasis)}</td>
                  <td className="vm-num">
                    {fmtCost(position.quantity * position.costBasis)}
                  </td>
                  <td>{position.note}</td>
                  <td>
                    <div className="vm-actions">
                      <button
                        className="vm-btn"
                        type="button"
                        disabled={pending}
                        onClick={() => setEditingPositionId(position.id)}
                      >
                        Edit
                      </button>
                      <button
                        className="vm-btn vm-btn-danger"
                        type="button"
                        disabled={pending}
                        onClick={() => run(() => deletePosition(position.id))}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="vm-total">
                <td>
                  {portfolio.positionCount}{' '}
                  {portfolio.positionCount === 1 ? 'position' : 'positions'}
                </td>
                <td />
                <td />
                <td className="vm-num">{fmtCost(portfolio.totalCostBasis)}</td>
                <td className="meta">total cost basis</td>
                <td />
              </tr>
            </tfoot>
          </table>
        )}
        {editingPosition ? (
          <form
            className="vm-form"
            key={editingPosition.id}
            onSubmit={(event) => submitPosition(event, editingPosition.id)}
          >
            <PositionFields position={editingPosition} />
            <div className="vm-actions">
              <button className="vm-btn" type="submit" disabled={pending}>
                Save position
              </button>
              <button
                className="vm-btn"
                type="button"
                disabled={pending}
                onClick={() => setEditingPositionId(null)}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <form className="vm-form" onSubmit={(event) => submitPosition(event)}>
            <PositionFields />
            <div className="vm-actions">
              <button className="vm-btn" type="submit" disabled={pending}>
                Add position
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="panel">
        <h2>AUDIT</h2>
        {audit.length === 0 ? (
          <p className="meta">No audited writes yet.</p>
        ) : (
          <>
            <ul className="vm-list">
              {visibleAudit.map((entry) => (
                <li className="vm-item" key={entry.id}>
                  <div className="vm-item-head">
                    <span className="tag">{entry.action}</span>
                    <span className="meta">{fmtDate(entry.createdAt)}</span>
                  </div>
                  <div className="meta">
                    {entry.entity}
                    {entry.detail ? ` · ${entry.detail}` : ''}
                  </div>
                  {(entry.actor || entry.deviceHint || entry.requestId) && (
                    <div className="meta num">
                      {entry.actor ? `actor ${entry.actor}` : ''}
                      {entry.deviceHint ? ` · ${entry.deviceHint}` : ''}
                      {entry.requestId
                        ? ` · req ${entry.requestId.slice(0, 8)}`
                        : ''}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {audit.length > visibleAudit.length && (
              <p className="meta">
                Showing latest {visibleAudit.length} of {audit.length} entries
                passed to this panel. Full trail is in the JSON export.
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}

export default VentureManager;
