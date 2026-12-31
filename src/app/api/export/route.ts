import { createHash, randomUUID } from 'node:crypto';
import { headers } from 'next/headers';
import { getSession } from '@/lib/auth';
import { buildExportPayload } from '@/lib/exportPayload';
import { listCuts, listDecisions, listNotes, listPrints, listSealLines, listTape } from '@/lib/ledger';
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
    const ua = (await headers().catch(() => null))?.get('user-agent') ?? '';
    const deviceHint = `${/Firefox\//.test(ua) ? 'Firefox' : /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Other'}/${/iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Other'}`;
    await addAuditEntry(session.userId, 'export.download', 'export', 'cave-export.json', {
      actor: session.username,
      actorId: session.userId,
      deviceHint,
      requestId: randomUUID(),
      summary: 'Export bundle downloaded (allowlist fields only)',
      payloadHash: createHash('sha256')
        .update(JSON.stringify({ action: 'export.download', format: 'json' }))
        .digest('hex'),
    });
    const [thesis, watchlist, positions, audit, notes, prints, tape, cuts, decisions, sealLines] =
      await Promise.all([
      listTheses(session.userId),
      listWatchlist(session.userId),
      listPositions(session.userId),
      listAudit(session.userId, 1000),
      listNotes(session.userId),
      listPrints(session.userId),
      listTape(session.userId),
      listCuts(session.userId),
      listDecisions(session.userId),
      listSealLines(session.userId),
    ]);

    // Field allowlist: no auth/session/credential material can leak.
    const payload = buildExportPayload({
      thesis,
      watchlist,
      positions,
      audit,
      notes,
      prints,
      tape,
      cuts,
      decisions,
      sealLines,
    });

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
