import { getMarkets, getNews, getOdds, getResilience } from '@/lib/feeds';
import {
  authorizeFeedRequest,
  FEED_CACHE_SECONDS,
  feedRateLimit,
  getFeedV1,
} from '@/lib/feedV1';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/feed/v1 — token-gated, read-only snapshot of the shared
 * news, resilience, market, and Polymarket feeds. No session cookie,
 * no writes, no personal data. Auth is enforced here; there is no
 * middleware gate on this app.
 */

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

function methodNotAllowed(): Response {
  return Response.json(
    { error: 'Method not allowed.' },
    { status: 405, headers: { Allow: 'GET', ...NO_STORE } },
  );
}

async function loadSources() {
  const [news, markets, alerts, odds] = await Promise.all([
    getNews(),
    getMarkets(),
    getResilience(),
    getOdds(),
  ]);
  return { news, markets, alerts, odds };
}

export async function GET(req: Request): Promise<Response> {
  if (!feedRateLimit(req)) {
    return Response.json(
      { error: 'Too many requests. Wait a minute.' },
      { status: 429, headers: { 'Retry-After': '60', ...NO_STORE } },
    );
  }

  const auth = authorizeFeedRequest(req);
  if (!auth.ok) {
    const message = auth.status === 503 ? 'Feed is not configured.' : 'Unauthorized.';
    return Response.json({ error: message }, { status: auth.status, headers: NO_STORE });
  }

  try {
    const body = await getFeedV1(loadSources);
    return Response.json(body, {
      status: 200,
      headers: {
        'Cache-Control': `private, max-age=${FEED_CACHE_SECONDS}`,
      },
    });
  } catch {
    return Response.json(
      { error: 'Feed unavailable.' },
      { status: 500, headers: NO_STORE },
    );
  }
}

export function POST(): Response {
  return methodNotAllowed();
}
export function PUT(): Response {
  return methodNotAllowed();
}
export function PATCH(): Response {
  return methodNotAllowed();
}
export function DELETE(): Response {
  return methodNotAllowed();
}
export function HEAD(): Response {
  return methodNotAllowed();
}
export function OPTIONS(): Response {
  return methodNotAllowed();
}
