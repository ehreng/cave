import { verifyRegistrationResponse } from '@simplewebauthn/server';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import {
  checkOrigin,
  checkRegistrationGate,
  consumeChallenge,
  createSession,
  getRpConfig,
  getSession,
  jsonError,
  rateLimit,
  SUPPORTED_ALGORITHM_IDS,
} from '@/lib/auth';
import { addCredential, createUserWithCredential, getUserById, type CaveCredential } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!rateLimit(req, 'register-verify')) return jsonError('Too many attempts. Wait a few minutes.', 429);
  if (!(await checkOrigin(req))) return jsonError('Bad origin.', 403);

  const challenge = await consumeChallenge('register');
  if (!challenge?.userId || !challenge.username) {
    return jsonError('Registration challenge expired. Start again.', 400);
  }

  const body = (await req.json().catch(() => ({}))) as {
    response?: RegistrationResponseJSON;
    inviteCode?: unknown;
  };
  if (!body.response) return jsonError('Missing registration response.', 400);

  // Re-check the new-account gate at verify time (options alone is not
  // enough: mode/code may have changed, and the endpoint must stand alone).
  // Signed-in add-passkey for the same user bypasses it.
  const session = await getSession();
  const isAddPasskey = Boolean(session && session.userId === challenge.userId);
  if (!isAddPasskey) {
    const gate = checkRegistrationGate(body.inviteCode);
    if (gate) return jsonError(gate.message, gate.status);
  }

  const { rpID, origin } = await getRpConfig();
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: body.response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      supportedAlgorithmIDs: SUPPORTED_ALGORITHM_IDS,
    });
  } catch {
    return jsonError('Passkey registration could not be verified.', 400);
  }
  if (!verification.verified) {
    return jsonError('Passkey registration could not be verified.', 400);
  }

  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
  const now = new Date().toISOString();
  const record: CaveCredential = {
    id: credential.id,
    userId: challenge.userId,
    publicKey: Buffer.from(credential.publicKey).toString('base64url'),
    counter: credential.counter,
    transports: credential.transports ?? [],
    deviceType: credentialDeviceType,
    backedUp: credentialBackedUp,
    createdAt: now,
    lastUsedAt: null,
  };

  try {
    if (isAddPasskey) {
      await addCredential(record);
    } else {
      if (await getUserById(challenge.userId)) {
        // Challenge was issued for a new account but the id now exists.
        return jsonError('Account already exists. Sign in instead.', 409);
      }
      await createUserWithCredential(
        { id: challenge.userId, username: challenge.username, displayName: challenge.username, createdAt: now },
        record,
      );
      await createSession(challenge.userId, challenge.username);
    }
  } catch (err) {
    const message = (err as Error).message;
    if (message === 'username-taken') return jsonError('That username is taken.', 409);
    if (message === 'credential-exists') return jsonError('That passkey is already registered.', 409);
    throw err;
  }

  return Response.json({ ok: true, username: challenge.username });
}
