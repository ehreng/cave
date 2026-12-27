import { randomUUID } from 'node:crypto';
import { generateRegistrationOptions } from '@simplewebauthn/server';
import {
  checkOrigin,
  checkRegistrationGate,
  getRpConfig,
  getSession,
  jsonError,
  rateLimit,
  setChallenge,
  SUPPORTED_ALGORITHM_IDS,
} from '@/lib/auth';
import {
  getCredentialsForUser,
  getUserById,
  getUserByUsername,
  normalizeUsername,
} from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Registration options. Two modes:
 * - Signed in: add another passkey to the current account (body ignored).
 * - Signed out: create a new account for { username } (user is only
 *   persisted after the ceremony verifies).
 */
export async function POST(req: Request) {
  if (!rateLimit(req, 'register-options')) return jsonError('Too many attempts. Wait a few minutes.', 429);
  if (!(await checkOrigin(req))) return jsonError('Bad origin.', 403);

  const session = await getSession();
  let userId: string;
  let username: string;

  if (session) {
    const user = await getUserById(session.userId);
    if (!user) return jsonError('Session user not found. Sign in again.', 401);
    userId = user.id;
    username = user.username;
  } else {
    const body = (await req.json().catch(() => ({}))) as {
      username?: unknown;
      inviteCode?: unknown;
    };
    // New-account gate (open/invite/closed). Signed-in add-passkey above
    // bypasses it. Checked before username lookup to avoid enumeration.
    const gate = checkRegistrationGate(body.inviteCode);
    if (gate) return jsonError(gate.message, gate.status);
    const normalized = normalizeUsername(body.username);
    if (!normalized) {
      return jsonError('Username must be 3-32 chars: lowercase letters, digits, _ . -', 400);
    }
    if (await getUserByUsername(normalized)) {
      return jsonError('That username is taken. Sign in instead, or pick another.', 409);
    }
    userId = randomUUID();
    username = normalized;
  }

  const { rpID } = await getRpConfig();
  const existing = await getCredentialsForUser(userId);
  const options = await generateRegistrationOptions({
    rpName: 'Cave',
    rpID,
    userName: username,
    userDisplayName: username,
    userID: new TextEncoder().encode(userId),
    attestationType: 'none',
    supportedAlgorithmIDs: SUPPORTED_ALGORITHM_IDS,
    excludeCredentials: existing.map((c) => ({ id: c.id, transports: c.transports })),
    authenticatorSelection: {
      residentKey: 'required', // discoverable credential => usernameless sign-in
      userVerification: 'required',
    },
  });

  await setChallenge({ challenge: options.challenge, type: 'register', userId, username });
  return Response.json(options);
}
