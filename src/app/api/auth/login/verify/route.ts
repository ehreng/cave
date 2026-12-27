import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import {
  checkOrigin,
  consumeChallenge,
  createSession,
  getRpConfig,
  jsonError,
  rateLimit,
} from '@/lib/auth';
import { getCredentialById, getUserById, updateCredentialAfterLogin } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!rateLimit(req, 'login-verify')) return jsonError('Too many attempts. Wait a few minutes.', 429);
  if (!(await checkOrigin(req))) return jsonError('Bad origin.', 403);

  const challenge = await consumeChallenge('login');
  if (!challenge) return jsonError('Sign-in challenge expired. Start again.', 400);

  const body = (await req.json().catch(() => ({}))) as { response?: AuthenticationResponseJSON };
  if (!body.response?.id) return jsonError('Missing sign-in response.', 400);

  const credential = await getCredentialById(body.response.id);
  if (!credential) return jsonError('That passkey is not registered here.', 401);
  // Username-based flow: the credential must belong to the named user.
  if (challenge.userId && credential.userId !== challenge.userId) {
    return jsonError('That passkey does not match the username.', 401);
  }
  const user = await getUserById(credential.userId);
  if (!user) return jsonError('Account not found.', 401);

  const { rpID, origin } = await getRpConfig();
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: body.response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: credential.id,
        publicKey: new Uint8Array(Buffer.from(credential.publicKey, 'base64url')),
        counter: credential.counter,
        transports: credential.transports,
      },
    });
  } catch {
    return jsonError('Passkey sign-in could not be verified.', 401);
  }
  if (!verification.verified) {
    return jsonError('Passkey sign-in could not be verified.', 401);
  }

  const { newCounter, credentialDeviceType, credentialBackedUp } = verification.authenticationInfo;
  await updateCredentialAfterLogin(credential.id, newCounter, credentialDeviceType, credentialBackedUp);
  await createSession(user.id, user.username);
  return Response.json({ ok: true, username: user.username });
}
