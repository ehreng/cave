'use client';

import { useEffect, useState } from 'react';
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';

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

function friendlyError(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === 'NotAllowedError') {
      return 'Passkey prompt was cancelled or timed out. Try again.';
    }
    if (err.name === 'InvalidStateError') {
      return 'That passkey is already registered for this account.';
    }
    return err.message;
  }
  return 'Something went wrong.';
}

export default function AuthPanel({
  registrationMode,
}: {
  registrationMode: 'open' | 'invite' | 'closed';
}) {
  const [username, setUsername] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: 'err' | 'ok' | ''; text: string }>({ kind: '', text: '' });
  const [supported, setSupported] = useState<boolean | null>(null);

  useEffect(() => {
    setSupported(browserSupportsWebAuthn());
  }, []);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setStatus({ kind: '', text: '' });
    try {
      await fn();
    } catch (err) {
      setStatus({ kind: 'err', text: friendlyError(err) });
    } finally {
      setBusy(false);
    }
  }

  const register = () =>
    run(async () => {
      const options = await postJson('/api/auth/register/options', { username, inviteCode });
      const response = await startRegistration({ optionsJSON: options });
      await postJson('/api/auth/register/verify', { response, inviteCode });
      window.location.href = '/dashboard';
    });

  const signInUsernameless = () =>
    run(async () => {
      const options = await postJson('/api/auth/login/options', {});
      const response = await startAuthentication({ optionsJSON: options });
      await postJson('/api/auth/login/verify', { response });
      window.location.href = '/dashboard';
    });

  const signInWithUsername = () =>
    run(async () => {
      const options = await postJson('/api/auth/login/options', { username });
      const response = await startAuthentication({ optionsJSON: options });
      await postJson('/api/auth/login/verify', { response });
      window.location.href = '/dashboard';
    });

  return (
    <div className="auth">
      <h1>CAVE</h1>
      <div className="meta">
        Private Auth · Zero 3rd-Party Trackers · Token Hygiene
      </div>
      <p className="meta">
        Sign in with a passkey — Face ID, Touch ID, Windows Hello, or a security
        key. No password.{' '}
        {registrationMode === 'closed'
          ? 'Registration is closed; sign in with an existing passkey.'
          : registrationMode === 'invite'
            ? 'Creating an account requires an invite code.'
            : 'Registration is open for testing.'}{' '}
        Each account is isolated and there is no recovery yet, so add a second
        passkey from another device after signing in.
      </p>
      {supported === false && (
        <p className="status err">
          This browser does not support passkeys (WebAuthn). Try a current
          Safari, Chrome, Edge, or Firefox over HTTPS or localhost.
        </p>
      )}
      <div className="row">
        <input
          aria-label="Username"
          placeholder="username"
          autoComplete="username webauthn"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          disabled={busy}
        />
      </div>
      {registrationMode === 'invite' && (
        <div className="row">
          <input
            aria-label="Invite code"
            placeholder="invite code"
            autoComplete="off"
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
            disabled={busy}
          />
        </div>
      )}
      <div className="row">
        {registrationMode !== 'closed' && (
          <button
            onClick={register}
            disabled={
              busy ||
              supported === false ||
              !username.trim() ||
              (registrationMode === 'invite' && !inviteCode.trim())
            }
          >
            Create account + passkey
          </button>
        )}
        <button onClick={signInWithUsername} disabled={busy || supported === false || !username.trim()}>
          Sign in with username
        </button>
      </div>
      <div className="row">
        <button onClick={signInUsernameless} disabled={busy || supported === false}>
          Sign in with passkey (no username)
        </button>
      </div>
      <div className={`status ${status.kind}`} role="status">{status.text}</div>
    </div>
  );
}
