# Cave Terminal — Muse Handoff & Post-`c526cc7` Hardening Doc

Source: Gemini feedback round, relayed by Ehren 2026-12-27. Saved verbatim
in substance; route names corrected to actual paths (`/dashboard`,
`/dashboard/map`, `/dashboard/venture`, `/dashboard/bots`, `/api/export`).

**Target:** `caveterminal.com` (live release `c526cc7`) + `Nephelis` repo
**Lane:** Visual/UX hierarchy, CSS/layout polish, provenance clarity,
`VENTURE` write/export contract, and pre-lock verification
**Guardrails:** Do not touch protected paths, lockfiles, or flywheel CI
scripts. Keep zero ads, zero third-party trackers, local-first/privacy-first
discipline, and `82083.net` restraint.

## 1. Executive Summary

Release `c526cc7`: geopolitics/macro odds with `pp` deltas, live USGS/NWS
resilience rail, Treasury curve + `2s10s` + FRED/crypto/gold-proxy, honest
`MODEL` divergences with method/inputs, cost-basis-only `VENTURE`, tile-free
`MAP`, honest `BOTS` (`0 bots`, `$0 spent`). Before closing registration via
Vercel env, polish provenance separation, news cap/overflow, idempotent
`VENTURE` writes, and lockout-safe passkey verification.

## 2. NOW Polish Targets

- **POSTURE strip:** one compact row, `tabular-nums`, `as_of`/`STALE` age
  tags, click-to-filter (`HAZARDS`, `MOVERS`, `BOOK`).
- **News:** hard-cap primary headlines 5–8 rows, text-first, graphics only
  top 2–3 flagged items (Cave decision: no external images — IP leak to
  publishers breaks zero-tracker), extras into `OVERFLOW (N)` drawer.
- **DIVERGENCES (MODEL):** distinct `MODEL` pill, compact inputs/method
  line, inspect drawer; MODEL never masquerades as tape print.
- **MAP:** zero tile/tracker requests; active USGS/NWS regions first, exact
  counts, `last_ok` timestamps.
- **⌘K & BOTS:** palette strictly navigation + capture (`HELP`, `POSTURE`,
  `ADD WATCH`, `THESIS`, `EXPORT`, `1–4`); BOTS stays `0 bots`/`$0 spent`
  with read-only link to Grok lane spec.

CSS guards: `.cave-tabular`, `.cave-posture-strip`, `.cave-badge-model`,
`.cave-news-overflow-bar` (see git history / globals.css for applied forms).

## 3. VENTURE Audit, Export & Idempotency Contract

All VENTURE/⌘K mutations through one server-side boundary with idempotency
keys and stripped export payloads.

- Actions: `THESIS_ADD | WATCH_ADD | PORT_ADD | EXPORT_RUN`
- Provenance tiers: `LIVE | CACHED | MODEL | STALE | OFFLINE | UNAVAILABLE`
- Write request: client-generated `idempotencyKey` UUID per submit;
  payload thesis {title, body?} / watch {ticker} / port {ticker, size,
  costBasis} — cost basis only, no invented mark.
- Audit entry: id, ts ISO-8601 UTC, action, actorId, deviceHint (never raw
  credentials), requestId, summary, payloadHash.
- Export bundle: exportedAt, provenance (`UNAVAILABLE` for live valuation),
  valuationNote "Cost basis only; live valuation unavailable", theses,
  watchlist, positions with `liveMark: null`, auditLog.

Acceptance:
- Hard reload confirms Postgres persistence.
- Replaying `idempotencyKey` does not duplicate thesis or audit rows.
- Exports exclude cookies, CSRF tokens, passkey handles; `liveMark` null.

## 4. Pre-Lock Verification Gate (before flipping Vercel env)

- [ ] Second-device passkey cold login + VENTURE read/write succeeds.
- [ ] Out-of-band recovery / break-glass path outside one browser profile.
- [ ] Unauthenticated `/dashboard`, `/dashboard/map`, `/dashboard/venture`,
      `/dashboard/bots`, `/api/export` → 401/403/redirect with
      `Cache-Control: no-store` on private responses.
- [ ] Connector failures (FRED, USGS, NWS, Polymarket) render STALE/OFFLINE
      + `as_of` age, never silent 0pp or blank panes.
- [ ] Close registration last; verify fresh invite attempts rejected.

## 5. Repo & Flywheel Alignment

- Reconcile duplicate `slack-gemini-bot.ts` (root vs `automation/scripts/`)
  once UI settles.
- Confirm GitHub Actions PR creation permissions + main branch protection
  on `ehreng/Nephelis` before trusting automated flywheel PRs.
- Keep `automation/scripts/flywheel-sync.ts` gate logging (`gate.logs`) and
  explicit pnpm commands intact.
