'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { addWatchlist, createThesis } from '@/lib/actions';
import { acceptCut, holdCut, pinBoard, proposeCut } from '@/lib/ledgerActions';

/**
 * Command palette — navigation + quick capture + filters, NOT a chatbot.
 * (Steer: "a data rich environment to make decisions quickly and see the
 * world clearly", not conversation.) The result area shows only the last
 * command's output; there is no chat transcript. ASK is one honest
 * not-connected line — the Grok lane has no API key and nothing is sent.
 *
 * Keys: ⌘K / Ctrl-K toggles, '/' opens, Esc closes, Enter runs,
 * ↑/↓ cycle command history (shell-style, in-memory only).
 * Number keys 1–7 switch tabs when not typing in a field.
 *
 * Write commands go through server actions in '@/lib/actions'
 * (addWatchlist / createThesis), which own server-side auth,
 * validation, and audit logging. This component never holds secrets.
 *
 * Mount-gated: renders nothing until mounted, so server HTML and first
 * client render match (no hydration mismatch). All styling hooks are
 * cp-* classes in globals.css (coordinator-owned); any transition must
 * be disabled under prefers-reduced-motion there.
 */

const TABS = [
  { key: '1', label: 'NOW', alias: '', href: '/dashboard' },
  { key: '2', label: 'MAP', alias: '', href: '/dashboard/map' },
  { key: '3', label: 'BOOK', alias: 'VENTURE', href: '/dashboard/venture' },
  { key: '4', label: 'BOTS', alias: '', href: '/dashboard/bots' },
  { key: '5', label: 'RECORD', alias: 'TAPE', href: '/dashboard/tape' },
  { key: '6', label: 'ENTRIES', alias: 'PRINTS', href: '/dashboard/prints' },
  { key: '7', label: 'FILE', alias: 'DESK', href: '/dashboard/desk' },
] as const;

const HELP_LINES = [
  'NOW · MAP · BOOK · BOTS · RECORD · ENTRIES · FILE — switch tab (or keys 1–7 outside a field). BOOK also answers VENTURE. RECORD also answers TAPE. ENTRIES also answers PRINTS. FILE also answers DESK.',
  'POSTURE — compact status summary',
  'PIN — freeze the source feeds. PIN <line> also freezes one line you type. A pin is not edited afterward.',
  'SANCTUARY — open the closed room. It has no browser.',
  'NEXT — propose the next sealed cut. It is labeled MODEL and it does not deploy.',
  'ACCEPT — open the feature on the waiting cut. HOLD leaves it closed.',
  'HOUSE — read the prospectus',
  'ADD WATCH <symbol> — add to watchlist',
  'THESIS <title> — capture a thesis',
  'EXPORT — download your data (/api/export)',
  'SIGN OUT — end session',
  'ASK <question> — Grok lane (not connected; nothing is sent)',
  'HELP · CLEAR · Esc closes · ⌘K or / opens',
];

const SUGGESTIONS = [
  'HELP',
  'POSTURE',
  'NOW',
  'MAP',
  'BOOK',
  'VENTURE',
  'BOTS',
  'RECORD',
  'TAPE',
  'ENTRIES',
  'PRINTS',
  'FILE',
  'DESK',
  'PIN',
  'SANCTUARY',
  'NEXT',
  'ACCEPT',
  'HOLD',
  'HOUSE',
  'ADD WATCH ',
  'THESIS ',
  'EXPORT',
  'SIGN OUT',
  'ASK ',
];

type ResultKind = 'info' | 'ok' | 'error';
interface Result {
  kind: ResultKind;
  lines: string[];
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export default function CommandPalette({
  postureLines = [],
}: {
  /** Compact summary lines for POSTURE, supplied by the server page. */
  postureLines?: string[];
}) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const historyRef = useRef<string[]>([]);
  const historyIdxRef = useRef<number | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  // Reuse one idempotency key per identical THESIS capture so a retry /
  // double-Enter cannot write the thesis twice (server also dedupes).
  const thesisKeyRef = useRef<{ title: string; key: string } | null>(null);
  const watchKeyRef = useRef<{ symbol: string; key: string } | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const openPalette = useCallback(() => {
    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setOpen(true);
  }, []);

  const closePalette = useCallback(() => {
    setOpen(false);
    setValue('');
    historyIdxRef.current = null;
    restoreFocusRef.current?.focus?.();
  }, []);

  // Focus the input on open.
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // Global keys: ⌘K/Ctrl-K toggle, '/' open, 1–7 tab switch.
  useEffect(() => {
    if (!mounted) return;
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (open) closePalette();
        else openPalette();
        return;
      }
      if (open || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      if (e.key === '/') {
        e.preventDefault();
        openPalette();
        return;
      }
      const tab = TABS.find((t) => t.key === e.key);
      if (tab) {
        e.preventDefault();
        router.push(tab.href);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mounted, open, openPalette, closePalette, router]);

  const run = useCallback(
    async (rawInput: string) => {
      const raw = rawInput.trim();
      if (!raw || busy) return;
      historyRef.current = [...historyRef.current.slice(-49), raw];
      historyIdxRef.current = null;

      const upper = raw.toUpperCase();
      const [head, ...restWords] = upper.split(/\s+/);
      const arg = raw.slice(head.length).trim();

      const tab = TABS.find((t) => t.label === upper || t.alias === upper);
      if (tab) {
        closePalette();
        router.push(tab.href);
        return;
      }

      switch (head) {
        case 'HELP':
          setResult({ kind: 'info', lines: HELP_LINES });
          return;
        case 'CLEAR':
          setResult(null);
          setValue('');
          return;
        case 'POSTURE':
          setResult({
            kind: 'info',
            lines:
              postureLines.length > 0
                ? postureLines
                : ['No posture summary supplied for this tab.'],
          });
          return;
        case 'ASK':
          // Honest disabled lane: no API key, no request, no chat UI.
          setResult({
            kind: 'error',
            lines: [
              'Grok lane not connected — no API key configured. Nothing was sent.',
            ],
          });
          return;
        case 'HOUSE':
        case 'PROSPECTUS':
          closePalette();
          router.push('/prospectus');
          return;
        case 'SANCTUARY':
          closePalette();
          router.push('/dashboard/sanctuary');
          return;
        case 'NEXT':
        case 'ACCEPT':
        case 'HOLD': {
          setBusy(true);
          try {
            const res = await (head === 'NEXT' ? proposeCut() : head === 'ACCEPT' ? acceptCut() : holdCut());
            if ('error' in res) setResult({ kind: 'error', lines: [res.error] });
            else {
              setResult({ kind: 'ok', lines: [res.note ?? 'Saved.'] });
              setValue('');
              router.refresh();
            }
          } catch {
            setResult({ kind: 'error', lines: ['Could not write the cut. Nothing was confirmed.'] });
          } finally {
            setBusy(false);
          }
          return;
        }
        case 'PIN': {
          setBusy(true);
          try {
            const res = await pinBoard(arg);
            if ('error' in res) setResult({ kind: 'error', lines: [res.error] });
            else {
              setResult({
                kind: 'ok',
                lines: [
                  arg
                    ? 'Board pinned with your line. Open RECORD to read it.'
                    : 'Board pinned. Open RECORD to read it.',
                ],
              });
              setValue('');
              router.refresh();
            }
          } catch {
            setResult({
              kind: 'error',
              lines: ['Could not pin the board. Nothing was confirmed.'],
            });
          } finally {
            setBusy(false);
          }
          return;
        }
        case 'EXPORT':
          setResult({ kind: 'info', lines: ['Exporting…'] });
          window.location.href = '/api/export';
          return;
        case 'SIGN':
        case 'SIGNOUT':
        case 'LOGOUT': {
          if (head === 'SIGN' && upper !== 'SIGN OUT') break;
          setBusy(true);
          try {
            const res = await fetch('/api/auth/logout', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: '{}',
            });
            if (!res.ok) throw new Error(`logout failed (${res.status})`);
            closePalette();
            router.push('/');
            router.refresh();
          } catch {
            setResult({
              kind: 'error',
              lines: ['Sign out failed. Session may still be active.'],
            });
          } finally {
            setBusy(false);
          }
          return;
        }
        case 'ADD': {
          const symbol = restWords[0] === 'WATCH' ? restWords[1] : undefined;
          if (!symbol) {
            setResult({
              kind: 'error',
              lines: ['Usage: ADD WATCH <symbol>'],
            });
            return;
          }
          setBusy(true);
          try {
            if (watchKeyRef.current?.symbol !== symbol) {
              watchKeyRef.current = { symbol, key: crypto.randomUUID() };
            }
            const res = await addWatchlist(
              { symbol, label: '', note: '' },
              watchKeyRef.current.key,
            );
            if ('error' in res) {
              setResult({ kind: 'error', lines: [res.error] });
            } else {
              setResult({ kind: 'ok', lines: [`Watching ${symbol}.`] });
              setValue('');
              router.refresh();
            }
          } catch {
            setResult({
              kind: 'error',
              lines: [`Could not add ${symbol}. Nothing was saved.`],
            });
          } finally {
            setBusy(false);
          }
          return;
        }
        case 'THESIS': {
          if (!arg) {
            setResult({ kind: 'error', lines: ['Usage: THESIS <title>'] });
            return;
          }
          setBusy(true);
          try {
            // Quick capture: neutral defaults, editable in VENTURE.
            if (thesisKeyRef.current?.title !== arg) {
              thesisKeyRef.current = { title: arg, key: crypto.randomUUID() };
            }
            const res = await createThesis(
              { title: arg, body: '', conviction: 3, horizon: '' },
              thesisKeyRef.current.key,
            );
            if ('error' in res) {
              setResult({ kind: 'error', lines: [res.error] });
            } else {
              setResult({
                kind: 'ok',
                lines: [`Thesis captured (conviction 3, edit in BOOK): ${arg}`],
              });
              setValue('');
              router.refresh();
            }
          } catch {
            setResult({
              kind: 'error',
              lines: ['Could not capture thesis. Nothing was saved.'],
            });
          } finally {
            setBusy(false);
          }
          return;
        }
        default:
          break;
      }

      setResult({
        kind: 'error',
        lines: [`Unknown command: ${head}. Type HELP.`],
      });
    },
    [busy, closePalette, postureLines, router],
  );

  function onInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closePalette();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void run(value);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const history = historyRef.current;
      if (history.length === 0) return;
      e.preventDefault();
      const cur = historyIdxRef.current;
      const next =
        e.key === 'ArrowUp'
          ? cur === null
            ? history.length - 1
            : Math.max(0, cur - 1)
          : cur === null
            ? null
            : cur + 1 >= history.length
              ? null
              : cur + 1;
      historyIdxRef.current = next;
      setValue(next === null ? '' : history[next]);
    }
  }

  if (!mounted) return null;

  const query = value.trim().toUpperCase();
  const suggestions = query
    ? SUGGESTIONS.filter(
        (s) => s.startsWith(query) && s.trim() !== query,
      ).slice(0, 6)
    : [];

  return (
    <>
      <button
        type="button"
        className="term-k cp-trigger"
        onClick={openPalette}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Command palette (⌘K or /)"
      >
        ⌘K
      </button>
      {open && (
        <div
          className="cp-overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closePalette();
          }}
        >
          <div
            className="cp-dialog"
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                closePalette();
                return;
              }
              if (e.key !== 'Tab' || !dialogRef.current) return;
              // Focus trap-lite: cycle Tab within the dialog only.
              const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
                'input:not(:disabled), button:not(:disabled)',
              );
              if (focusables.length === 0) return;
              const first = focusables[0];
              const last = focusables[focusables.length - 1];
              if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
              } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
              }
            }}
          >
            <div className="cp-row">
              <label className="cp-prompt" htmlFor="cave-cmd-input">
                ⌘K
              </label>
              <input
                id="cave-cmd-input"
                ref={inputRef}
                className="cp-input"
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  historyIdxRef.current = null;
                }}
                onKeyDown={onInputKeyDown}
                placeholder="HELP · POSTURE · ADD WATCH NVDA · THESIS …"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                disabled={busy}
                aria-describedby="cave-cmd-result"
              />
              <button
                type="button"
                className="cp-run"
                disabled={busy || !value.trim()}
                onClick={() => void run(value)}
              >
                {busy ? '…' : 'RUN'}
              </button>
            </div>
            {suggestions.length > 0 && (
              <ul className="cp-suggestions" role="listbox" aria-label="Commands">
                {suggestions.map((s) => (
                  <li key={s} role="option" aria-selected={false}>
                    <button
                      type="button"
                      className="cp-suggestion"
                      onClick={() => {
                        setValue(s);
                        inputRef.current?.focus();
                      }}
                    >
                      {s.trim()}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div
              id="cave-cmd-result"
              className={
                result
                  ? `cp-result cp-result-${result.kind}`
                  : 'cp-result cp-result-empty'
              }
              role={result?.kind === 'error' ? 'alert' : 'status'}
              aria-live="polite"
            >
              {result
                ? result.lines.map((line, i) => (
                    <div className="cp-result-line" key={i}>
                      {line}
                    </div>
                  ))
                : 'Navigation + quick capture. Type HELP.'}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
