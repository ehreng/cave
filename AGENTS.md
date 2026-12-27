# AGENTS.md — Cave

Instructions for AI agents (and humans) working in this repository.

## Mission

Build **Cave**, a privacy-first, zero-ad, command-driven intelligence
terminal under the Nephelis umbrella. High-density, text-first,
keyboard-driven. KISS, on-the-fly rendering, TTL caching, strict separation
of read views from write/alert/export actions.

## Golden rules

1. **No fake data, ever.** Never invent market prints, telemetry, headlines,
   odds, or feeds. Every displayed value carries a status label —
   **LIVE / CACHED / OFFLINE / MODEL** — plus source and timestamp where
   applicable. Empty panels say they are empty.
2. **Secrets never committed.** No `.env*` (except `.env.example` with blank
   values), no API keys, no `.data/` contents. All secrets are server-only;
   never expose them to the client bundle or `NEXT_PUBLIC_*`.
3. **Auth checks server-side, every time.** Every page, API route, and
   server action that touches user data verifies the session itself.
   Middleware is defense in depth, never the only boundary. Write, alert,
   and export actions additionally need validation, rate limiting, and
   audit logging before they ship.
4. **Passkey discipline.** User verification stays `required`. Challenges
   stay short-lived, single-use, and bound to ceremony + user. Never claim
   "quantum-proof" biometrics or similar — label unverified claims MODEL.
5. **Zero third-party trackers/scripts.** CSP stays same-origin. Any new
   external origin needs explicit human approval and a README note.
6. **Agents propose, humans merge.** Open reviewable PRs; do not push to
   `main` or deploy without human approval. The founder can pause/override
   any loop.
7. **Bandwidth is a feature.** Prefer text, tables, and small SVG/CSS over
   photography. Large geometry/assets are cached static files loaded on
   demand, never inlined into every page.

## Repo map

| Path | Role |
| --- | --- |
| `src/app/page.tsx` | Sign-in / registration entry (redirects signed-in users) |
| `src/app/dashboard/` | Server-side protected terminal shell |
| `src/app/api/auth/` | Passkey register/login/logout route handlers |
| `src/app/components/` | Client components (WebAuthn ceremonies, actions) |
| `src/lib/auth.ts` | Sessions, challenges, RP config, rate limiting |
| `src/lib/store.ts` | User/credential store (Postgres when `DATABASE_URL` set; file-based local fallback) |
| `db/schema.sql` | Postgres schema (keep in sync with `SCHEMA_SQL` in `src/lib/store.ts`) |
| `docs/deploy.md` | Deploy plan for caveterminal.com (Vercel + Neon) |

## Working notes

- The file store fallback in `src/lib/store.ts` (no `DATABASE_URL`) is
  for local/single-instance testing only. Production uses Postgres
  behind the same interface. Do not build features that assume the file
  store is durable or shared.
- Registration is gated by `CAVE_REGISTRATION_MODE` (open/invite/closed;
  production defaults to invite). Do not weaken the gate, and do not add
  private/shared data features until a real admin/per-user invite design
  exists.
- Validate before calling work done: `npm run typecheck && npm run build`,
  then smoke-test sign-in flows you touched. Say plainly what you did not
  test (e.g. a real authenticator ceremony).
