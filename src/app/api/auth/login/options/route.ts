import { generateAuthenticationOptions } from '@simplewebauthn/server';
import { checkOrigin, getRpConfig, jsonError, rateLimit, setChallenge } from '@/lib/auth';
import { getCredentialsForUser, getUserByUsername, normalizeUsername } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Authentication options. With no username: usernameless flow (discoverable
 * credentials, browser offers passkeys for this domain). With a username:
 * restrict to that user's credentials. Unknown usernames get the same
 * generic options shape to avoid account enumeration.
 */
export async function POST(req: Request) {
  if (!rateLimit(req, 'login-options')) return jsonError('Too many attempts. Wait a few minutes.', 429);
  if (!(await checkOrigin(req))) return jsonError('Bad origin.', 403);

  const body = (await req.json().catch(() => ({}))) as { username?: unknown };
  const username = body.username ? normalizeUsername(body.username) : null;
  if (body.username && !username) return jsonError('Invalid username.', 400);

  let allowCredentials: { id: string; transports?: string[] }[] = [];
  let userId: string | undefined;
  if (username) {
    const user = await getUserByUsername(username);
    if (user) {
      userId = user.id;
      const creds = await getCredentialsForUser(user.id);
      allowCredentials = creds.map((c) => ({ id: c.id, transports: c.transports }));
    }
  }

  const { rpID } = await getRpConfig();
  const options = await generateAuthenticationOptions({
    rpID,
    allowCredentials,
    userVerification: 'required',
  });

  await setChallenge({
    challenge: options.challenge,
    type: 'login',
    userId,
    username: username ?? undefined,
  });
  return Response.json(options);
}
