# Cave — collaboration brief (Muse / Grok / Gemini)

One page so every agent works from the same facts. Founder (Ehren)
approves consequential actions; agents propose, humans merge
(see `AGENTS.md`).

## What Cave is

Privacy-first, zero-ad, command-driven intelligence terminal under the
Nephelis umbrella. High-density, text-first, keyboard-driven.
82083.net restraint: no retro neon, no cosplay, no trackers.
Repo: `ehreng/cave` (public). Cave is **not** in the Nephelis repo.

## Domains

- **caveterminal.com** — the actual URL and the only passkey domain
  (`CAVE_RP_ID=caveterminal.com`). Passkeys are domain-bound; moving
  domains orphans credentials.
- **hamburger.food** — vanity/camouflage redirect only. It never serves
  the app and is never a passkey domain.
- Deploy target: Vercel + Neon Postgres. See `docs/deploy.md`.

## NOW layout (opening screen)

- Polymarket **ODDS** full-width up top.
- **NEWS** left/center: text-only, hard cap 8 rows on the primary wire,
  rest behind an overflow drawer (`details`/`summary`, no JS). No
  external publisher images: they would leak the reader's IP to third
  parties and break the zero-tracker rule.
- **RESILIENCE / SHTF** rail on the right.
- **MARKETS** (+ divergences/thesis) secondary; **MAP** lower-right on
  desktop. Mobile stacks: odds, news, rail, markets, map.
- Subtle low-opacity guilloche/lattice seal, pure CSS, respecting
  `prefers-reduced-motion`.

## Lanes

- **Visual/UX lane:** `src/app/dashboard/page.tsx`, `src/app/globals.css`,
  presentational server components in `src/app/components/`,
  `src/app/layout.tsx` metadata/viewport, presentational-only
  `src/app/page.tsx`, and `docs/`.
- **Protected — do not touch without explicit founder approval:**
  auth/store/API routes (`src/lib/`, `src/app/api/`),
  `package.json` / `package-lock.json`, CI/flywheel scripts,
  registration gate, session/challenge logic.

## Audit rules for any diff

1. **Next.js/RSC:** no hydration mismatches, no Turbopack regressions,
   no inline SSR SVG bloat (map geometry is a cached static asset loaded
   on demand), no unguarded client state mutations. Prefer server
   components; timestamps come from the server data layer, never a
   client clock.
2. **CSS/layout:** `tabular-nums`, hairline borders, clear overflow/cap
   behavior, visible `:focus-visible`, honest disabled semantics
   (`aria-current` / `aria-disabled`) instead of fake affordances.
3. **Provenance & safety:** every value labeled
   **LIVE / CACHED / OFFLINE / MODEL** with `as_of` (`as_of —` when no
   source). No fake feeds, odds, headlines, or prints. Zero third-party
   trackers/scripts; CSP stays same-origin. No write/alert/export action
   ships unconfirmed — each needs server-side auth, validation,
   persistence, and audit logging first.

## Current state (2026-12-27)

Live at caveterminal.com (Vercel + Neon; hamburger.food redirect-only).
Passkey auth + invite gate. NOW is a data-rich decision screen: POSTURE
strip, Polymarket odds (geo/macro-filtered, pp deltas), capped RSS news,
live resilience rail (USGS + NWS), Coinbase spot + Treasury yields +
FRED Brent/WTI/VIX, MODEL divergences from fetched inputs, thesis/book
summary, map panel. Real tab routes: NOW/MAP/VENTURE/BOTS. VENTURE:
thesis/watchlist/positions CRUD + audit log + JSON export, all
session-checked, validated, rate-limited, user-isolated. Command palette
(⌘K, `/`, keys 1–4) is navigation + quick capture — not a chatbot; ASK
stays honestly not-connected until a Grok key exists. BOTS registry all
OFFLINE. Founder steer: data-rich environment for fast decisions and
seeing the world clearly; density over conversation.

## Gemini feedback round (2026-12-27)

Applied: POSTURE one line per metric with `as_of`/STALE age tags and
MOVERS/HAZARDS/BOOK jump-to-panel links; news hard cap 8 + overflow
drawer, text-only (no external images — IP-leak/tracker decision);
DIVERGENCES distinct filled MODEL pill + formula/window/source-ids +
inspect-inputs drawer; audit entries record actor, coarse device hint
(UA family only), and per-action request id (idempotent schema
migration + file-store parity); thesis/position double-submit guard
(idempotency key + 15s identical-create dedupe window); export field
allowlist (no auth/session material); MAP active regions sorted first
with exact counts + `last_ok`; palette focus trap-lite (Tab cycles,
Esc closes, focus returns to opener); BOTS read-only Grok-lane spec
link, still 0 bots / $0; private routes (`/dashboard*`, `/api/*`)
serve `Cache-Control: no-store`.
Contract alignment (docs/muse-handoff-cave.md §3): client UUID
idempotency key per submit, persisted unique per user on entity + audit
rows — replay returns prior result, no duplicate thesis/position/
watchlist/audit rows (file-store replay test passes; Postgres via
unique partial indexes). Audit: actorId, deviceHint (UA family only),
requestId, summary, payloadHash (sha256 canonical payload). Export
bundle: exportedAt, provenance UNAVAILABLE, valuationNote, theses/
watchlist/positions (liveMark: null), auditLog — allowlist only.
Provenance tiers LIVE/CACHED/STALE/OFFLINE/MODEL/UNAVAILABLE; past-TTL
values render STALE with as_of age, failures OFFLINE with message.
Deferred: passkey-recovery confirmation and closing registration are
founder actions, not code; graphics in news stay off per above.

## How to propose changes

- Exact file/line targets and minimal CSS/TSX diffs; P0/P1 critiques
  first, then the diff.
- State what you verified (`npm run typecheck`, production build,
  smoke tests) and plainly what you did not test.
- No invented data, partners, contracts, or science — in code, docs,
  or copy. Empty panels say they are empty.
