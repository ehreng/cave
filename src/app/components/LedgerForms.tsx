'use client';

import { useState, useTransition, type FormEvent } from 'react';
import {
  acceptCut,
  holdCut,
  pinBoard,
  proposeCut,
  removeNote,
  removePrint,
  saveNote,
  savePrint,
  saveSealLine,
} from '@/lib/ledgerActions';

function useLedgerAction() {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  function run(work: () => Promise<{ ok: true; note?: string } | { error: string }>, okText: string) {
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await work();
        if ('error' in result) setMessage({ kind: 'err', text: result.error });
        else setMessage({ kind: 'ok', text: result.note ?? okText });
      } catch {
        setMessage({ kind: 'err', text: 'The write did not finish. Nothing new was confirmed.' });
      }
    });
  }

  return { pending, message, run };
}

function Status({ message }: { message: { kind: 'ok' | 'err'; text: string } | null }) {
  if (!message) return null;
  return (
    <p className={`status ${message.kind === 'err' ? 'err' : 'ok'}`} role="status">
      {message.text}
    </p>
  );
}

export function NoteComposer() {
  const { pending, message, run } = useLedgerAction();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    run(async () => {
      const result = await saveNote({
        title: String(data.get('title') ?? ''),
        body: String(data.get('body') ?? ''),
      });
      if (!('error' in result)) form.reset();
      return result;
    }, 'Note stored on this server.');
  }

  return (
    <form className="vm-form" onSubmit={onSubmit}>
      <label className="vm-field">
        Title
        <input className="vm-input" name="title" required maxLength={200} disabled={pending} />
      </label>
      <label className="vm-field">
        Note
        <textarea className="vm-textarea" name="body" required maxLength={8000} disabled={pending} />
      </label>
      <button type="submit" disabled={pending}>
        {pending ? 'Storing…' : 'Store note'}
      </button>
      <Status message={message} />
    </form>
  );
}

export function DeleteNote({ id }: { id: string }) {
  const { pending, message, run } = useLedgerAction();
  return (
    <span className="vm-actions">
      <button
        type="button"
        className="vm-btn vm-btn-danger"
        disabled={pending}
        onClick={() => run(() => removeNote(id), 'Note deleted.')}
      >
        Delete
      </button>
      <Status message={message} />
    </span>
  );
}

export function PrintComposer() {
  const { pending, message, run } = useLedgerAction();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const local = String(data.get('observedLocal') ?? '');
    const observedMs = local ? new Date(local).getTime() : NaN;
    run(async () => {
      const result = await savePrint({
        label: String(data.get('label') ?? ''),
        market: String(data.get('market') ?? ''),
        side: String(data.get('side') ?? ''),
        size: String(data.get('size') ?? ''),
        unit: String(data.get('unit') ?? ''),
        observedAt: Number.isFinite(observedMs) ? new Date(observedMs).toISOString() : '',
        note: String(data.get('note') ?? ''),
      });
      if (!('error' in result)) form.reset();
      return result;
    }, 'Print stored. It is labeled USER. No score was saved.');
  }

  return (
    <form className="vm-form" onSubmit={onSubmit}>
      <label className="vm-field">
        Wallet label
        <input className="vm-input" name="label" required maxLength={120} disabled={pending} autoComplete="off" />
      </label>
      <label className="vm-field">
        Market
        <input className="vm-input" name="market" required maxLength={300} disabled={pending} />
      </label>
      <label className="vm-field">
        Side
        <select className="vm-input" name="side" defaultValue="UNKNOWN" disabled={pending}>
          <option value="YES">YES</option>
          <option value="NO">NO</option>
          <option value="UNKNOWN">UNKNOWN</option>
        </select>
      </label>
      <label className="vm-field">
        Size you saw
        <input className="vm-input" name="size" required inputMode="decimal" disabled={pending} />
      </label>
      <label className="vm-field">
        Unit
        <select className="vm-input" name="unit" defaultValue="USDC" disabled={pending}>
          <option value="USDC">USDC</option>
          <option value="SHARES">SHARES</option>
        </select>
      </label>
      <label className="vm-field">
        When you saw it
        <input className="vm-input" name="observedLocal" type="datetime-local" required disabled={pending} />
      </label>
      <label className="vm-field">
        Note
        <input className="vm-input" name="note" maxLength={1000} disabled={pending} />
      </label>
      <button type="submit" disabled={pending}>
        {pending ? 'Storing…' : 'Store print'}
      </button>
      <Status message={message} />
    </form>
  );
}

export function DeletePrint({ id }: { id: string }) {
  const { pending, message, run } = useLedgerAction();
  return (
    <button
      type="button"
      className="vm-btn vm-btn-danger"
      disabled={pending}
      onClick={() => run(() => removePrint(id), 'Print deleted.')}
    >
      {pending ? '…' : 'Delete'}
    </button>
  );
}

export function PinControl() {
  const { pending, message, run } = useLedgerAction();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const line = String(new FormData(form).get('you') ?? '');
    run(async () => {
      const result = await pinBoard(line);
      if (!('error' in result)) form.reset();
      return result;
    }, line.trim() ? 'Board pinned with your line.' : 'Board pinned.');
  }

  return (
    <form className="vm-form" onSubmit={onSubmit}>
      <label className="vm-field">
        What I am doing
        <input
          className="vm-input"
          name="you"
          maxLength={240}
          autoComplete="off"
          disabled={pending}
          aria-describedby="pin-you-hint"
        />
      </label>
      <p id="pin-you-hint" className="meta">
        Optional. Frozen on the pin. It is not a price and it is not edited afterward.
      </p>
      <button type="submit" disabled={pending}>
        {pending ? 'Reading the board…' : 'Pin the board now'}
      </button>
      <Status message={message} />
    </form>
  );
}

export function CutControls({ hasPending }: { hasPending: boolean }) {
  const { pending, message, run } = useLedgerAction();
  return (
    <div className="vm-form">
      <button type="button" disabled={pending} onClick={() => run(() => proposeCut(), 'Next cut proposed.')}>
        {pending ? 'Reading the save…' : 'Propose the next cut'}
      </button>
      <button type="button" disabled={pending || !hasPending} onClick={() => run(() => acceptCut(), 'Cut accepted.')}>
        Accept
      </button>
      <button type="button" disabled={pending || !hasPending} onClick={() => run(() => holdCut(), 'Cut held.')}>
        Hold
      </button>
      <Status message={message} />
    </div>
  );
}

export function SealLineComposer() {
  const { pending, message, run } = useLedgerAction();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = String(new FormData(form).get('body') ?? '');
    run(async () => {
      const result = await saveSealLine(body);
      if (!('error' in result)) form.reset();
      return result;
    }, 'Line kept.');
  }

  return (
    <form className="vm-form" onSubmit={onSubmit}>
      <label className="vm-field">
        Sanctuary line
        <input className="vm-input" name="body" maxLength={240} autoComplete="off" disabled={pending} />
      </label>
      <p className="meta">Appended in this room. Not edited. Not a feed.</p>
      <button type="submit" disabled={pending}>
        {pending ? 'Keeping…' : 'Keep this line'}
      </button>
      <Status message={message} />
    </form>
  );
}
