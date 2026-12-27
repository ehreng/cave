import type {
  CaveAuditEntry,
  CavePosition,
  CaveThesis,
  CaveWatchlistEntry,
} from '@/lib/store';

/**
 * Export bundle — explicit field allowlist (handoff contract §3).
 *
 * Assembled field-by-field so auth/session material (cookies, CSRF
 * tokens, passkey handles/credential public keys) can never leak into
 * a download, even if store row shapes grow later. Live valuation is
 * UNAVAILABLE: positions carry liveMark: null and cost basis only —
 * no invented marks.
 */
export function buildExportPayload(input: {
  thesis: CaveThesis[];
  watchlist: CaveWatchlistEntry[];
  positions: CavePosition[];
  audit: CaveAuditEntry[];
}) {
  return {
    exportedAt: new Date().toISOString(),
    provenance: 'UNAVAILABLE',
    valuationNote: 'Cost basis only; live valuation unavailable',
    theses: input.thesis.map((t) => ({
      id: t.id,
      title: t.title,
      body: t.body,
      conviction: t.conviction,
      horizon: t.horizon,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    })),
    watchlist: input.watchlist.map((w) => ({
      id: w.id,
      symbol: w.symbol,
      label: w.label,
      note: w.note,
      createdAt: w.createdAt,
    })),
    positions: input.positions.map((p) => ({
      id: p.id,
      symbol: p.symbol,
      quantity: p.quantity,
      costBasis: p.costBasis,
      liveMark: null,
      note: p.note,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    })),
    auditLog: input.audit.map((a) => ({
      id: a.id,
      ts: a.createdAt,
      action: a.action,
      actorId: a.actorId,
      deviceHint: a.deviceHint,
      requestId: a.requestId,
      summary: a.summary,
      payloadHash: a.payloadHash,
    })),
  };
}
