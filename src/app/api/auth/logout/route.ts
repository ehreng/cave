import { checkOrigin, destroySession, jsonError } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await checkOrigin(req))) return jsonError('Bad origin.', 403);
  await destroySession();
  return Response.json({ ok: true });
}
