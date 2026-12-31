import type { CaseNote, EvolutionCut, EvolutionDecision, SealLine, TapePin, WalletPrint } from '@/lib/ledger';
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
  notes: CaseNote[];
  prints: WalletPrint[];
  tape: TapePin[];
  cuts?: EvolutionCut[];
  decisions?: EvolutionDecision[];
  sealLines?: SealLine[];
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
    notes: input.notes.map((n) => ({
      id: n.id,
      title: n.title,
      body: n.body,
      createdAt: n.createdAt,
      updatedAt: n.updatedAt,
    })),
    prints: input.prints.map((p) => ({
      id: p.id,
      label: p.label,
      market: p.market,
      side: p.side,
      size: p.size,
      unit: p.unit,
      observedAt: p.observedAt,
      note: p.note,
      createdAt: p.createdAt,
      provenance: 'USER',
    })),
    tape: input.tape.map((t) => ({
      id: t.id,
      pinnedAt: t.pinnedAt,
      payload: {
        version: t.payload.version,
        odds: t.payload.odds,
        news: t.payload.news,
        markets: t.payload.markets,
        ...(t.payload.situation ? { situation: t.payload.situation } : {}),
        ...(t.payload.you ? { you: { line: t.payload.you.line } } : {}),
        ...(t.payload.cave ? { cave: { attached: false as const } } : {}),
      },
    })),
    cuts: (input.cuts ?? []).map((cut) => ({
      id: cut.id,
      sealId: cut.sealId,
      title: cut.title,
      body: cut.body,
      createdAt: cut.createdAt,
      provenance: 'MODEL',
    })),
    cutDecisions: (input.decisions ?? []).map((row) => ({
      id: row.id,
      cutId: row.cutId,
      decision: row.decision,
      createdAt: row.createdAt,
      provenance: 'USER',
    })),
    sanctuaryLines: (input.sealLines ?? []).map((line) => ({
      id: line.id,
      body: line.body,
      createdAt: line.createdAt,
      provenance: 'USER',
    })),
  };
}
