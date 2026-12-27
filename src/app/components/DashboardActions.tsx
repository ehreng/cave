'use client';

import { useState } from 'react';
import { startRegistration } from '@simplewebauthn/browser';

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

export default function DashboardActions() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  async function addPasskey() {
    setBusy(true);
    setStatus('');
    try {
      const options = await postJson('/api/auth/register/options', {});
      const response = await startRegistration({ optionsJSON: options });
      await postJson('/api/auth/register/verify', { response });
      setStatus('Passkey added. You can now sign in from this device too.');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Could not add passkey.');
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    try {
      await postJson('/api/auth/logout', {});
    } finally {
      window.location.href = '/';
    }
  }

  return (
    <div>
      <div className="dock">
        <button onClick={addPasskey} disabled={busy}>Add passkey (another device)</button>
        <button onClick={signOut} disabled={busy}>Sign out</button>
      </div>
      {status && <div className="status" role="status">{status}</div>}
    </div>
  );
}
