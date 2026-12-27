import { getSession } from '@/lib/auth';
import {
  addAuditEntry,
  listAudit,
  listPositions,
  listTheses,
  listWatchlist,
} from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/export — download the signed-in user's own venture data as
 * JSON. Session verified here (never middleware alone); the export
 * itself is audit-logged before the payload is assembled, so the
 * downloaded audit trail includes this export. Audit is capped at the
 * 1000 most recent entries (listAudit clamp).
 */
export async function GET(): Promise<Response> {
  const session = await getSession();
  if (!session) {
    return Response.json(
      { error: 'Not signed in.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  try {
    await addAuditEntry(session.userId, 'export.download', 'export', 'cave-export.json');
    const [thesis, watchlist, positions, audit] = await Promise.all([
      listTheses(session.userId),
      listWatchlist(session.userId),
      listPositions(session.userId),
      listAudit(session.userId, 1000),
    ]);

    const payload = {
      exported_at: new Date().toISOString(),
      user: { username: session.username },
      thesis,
      watchlist,
      positions,
      audit,
    };

    return new Response(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="cave-export.json"',
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('export failed:', err);
    return Response.json(
      { error: 'Export failed. Try again.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
