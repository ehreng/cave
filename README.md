# Cave

**Cave Intelligence Terminal** — a privacy-first, zero-ad, command-driven
intelligence terminal, built under the [Nephelis](https://github.com/ehreng/Nephelis)
umbrella. High-density, text-first, keyboard-driven. No trackers, no ads, no
invented data.

> **Status: early testing.** This repo currently contains a minimal,
> working scaffold: passkey sign-in (desktop + mobile), an invite gate for
> new accounts, Postgres-backed storage for deployment (file store for
> local dev), and a protected terminal shell whose panels are honestly
> labeled `OFFLINE`/empty. Deployment target for mobile testing is
> `caveterminal.com` on Vercel + Neon — see
> [`docs/deploy.md`](./docs/deploy.md). Market,
> intel, map, venture, and bot integrations are not wired yet — they land
> one vertical slice at a time, each with a real source, a timestamp, and a
> status label. Do not rely on this as the sole access path to anything
> important yet (see [Known limits](#known-limits)).

## What Cave is

- **Tabs:** `[1] NOW` · `[2] MAP` · `[3] VENTURE` · `[4] BOTS`, plus OPSEC
  readout and a `⌘K` command bar (`NVDA GP`, `NI OIL`, `POSTURE`, `HELP`).
- **NOW** is the core view: live stream, divergences, thesis/watchlist,
  markets/heat/yields/Brent–WTI/temp, tactical map, intel, odds, bots.
- **Data discipline:** every value is labeled **LIVE / CACHED / OFFLINE /
  MODEL**, with source and timestamp. Cave never invents market prints,
  telemetry, or feeds. An empty panel says so.
- **Privacy discipline:** zero third-party trackers or scripts, strict CSP,
  server-only secrets, read views separated from write/alert/export actions.

## What's in this scaffold

- Next.js (App Router) + TypeScript, no extra UI framework — terminal CSS only.
- **Passkey registration and sign-in** with
  [@simplewebauthn/server](https://simplewebauthn.dev) +
  [@simplewebauthn/browser](https://simplewebauthn.dev):
  - Discoverable credentials (resident keys) → **usernameless sign-in**.
  - Username-based sign-in also supported.
  - `userVerification: required` (Face ID / Touch ID / Windows Hello / PIN),
    attestation `none`.
  - Signed-in users can **add another passkey** for another device.
- Server-side protected `/dashboard`, sign-out, 7-day HMAC-signed
  `httpOnly` session cookie (`SameSite=Lax`, `Secure` in production).
- Challenges are short-lived (5 min), single-use, `httpOnly`, and
  HMAC-signed with ceremony type + user binding.
- Basic in-memory rate limiting on auth endpoints, origin checks on POSTs,
  and security headers (CSP, `nosniff`, referrer policy, permissions policy,
  COOP/CORP, HSTS in production).
- **Invite gate** for new accounts (`CAVE_REGISTRATION_MODE`:
  `open` / `invite` / `closed`; defaults to open in development, invite
  in production). Signed-in add-passkey bypasses it.
- User/credential store: **Postgres** when `DATABASE_URL` is set
  (schema in [`db/schema.sql`](./db/schema.sql), created idempotently on
  first use), otherwise a file-based JSON store under `.data/` for local,
  single-instance testing only (see limits).

## Run it locally

Requirements: Node 20+ (developed on Node 24), npm.

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. `localhost` is a secure context, so passkeys
work there for desktop testing without HTTPS.

Production build:

```bash
AUTH_SECRET="$(openssl rand -base64 48)" npm run build
AUTH_SECRET="..." npm run start
```

`AUTH_SECRET` is **required in production** (the app refuses to sign
sessions without it). In local dev, if it is unset, Cave generates one and
stores it in `.data/auth-secret` (gitignored). See `.env.example`.

## Test passkeys

### Desktop (localhost)

1. `npm run dev`, open <http://localhost:3000>.
2. Enter a username (3–32 chars: lowercase letters, digits, `_ . -`) and
   click **Create account + passkey**. Approve with Touch ID / Windows
   Hello / security key. You land on `/dashboard`.
3. Click **Sign out**, then **Sign in with passkey (no username)** — the
   browser should offer your Cave passkey directly (discoverable credential).
4. Sign out again and try **Sign in with username**.
5. While signed in, use **Add passkey (another device)** to register a
   second credential (e.g. a security key, or your phone via QR/hybrid flow
   if your browser offers it).

### Mobile

Passkeys require a **secure context on a real domain**. A LAN IP address
(`http://192.168.x.x:3000`) will **not** work for WebAuthn, and neither will
plain HTTP on a public host.

1. Deploy to an HTTPS domain. The planned deployment is
   `caveterminal.com` on Vercel + Neon Postgres — full steps in
   [`docs/deploy.md`](./docs/deploy.md).
2. Set env for that domain:
   ```bash
   CAVE_RP_ID=caveterminal.com
   CAVE_ORIGIN=https://caveterminal.com
   AUTH_SECRET=...   # long random value
   DATABASE_URL=...  # Neon pooled connection string
   ```
3. Open the site on the phone, create an account or sign in — Face ID /
   fingerprint / device PIN approves the ceremony. Synced passkeys
   (iCloud Keychain, Google Password Manager) can also make a credential
   created on one device available on another, depending on platform.

### Passkeys are domain-bound

A credential is bound to the Relying Party ID (domain) where it was created.
A passkey created on `localhost` will not work on your production domain,
and changing domains later orphans existing credentials. Pick the real
domain before registering credentials you care about.

## Configuration

| Variable | Required | Purpose |
| --- | --- | --- |
| `AUTH_SECRET` | Production | HMAC-signs session + challenge cookies. `openssl rand -base64 48`. Dev fallback: generated into `.data/auth-secret`. |
| `DATABASE_URL` | Production | Postgres connection string (Neon pooled string on Vercel). When set, users/credentials live in Postgres; when unset, the local file store under `.data/` is used. |
| `CAVE_RP_ID` | Production | WebAuthn Relying Party ID, e.g. `caveterminal.com`. Falls back to request Host if unset. |
| `CAVE_ORIGIN` | Production | Expected origin, e.g. `https://caveterminal.com`. Falls back to request Host/proto if unset. |
| `CAVE_REGISTRATION_MODE` | No | `open`, `invite`, or `closed` for new accounts. Default: `open` in development, `invite` in production. |
| `CAVE_INVITE_CODE` | Invite mode | Shared invite code required to create an account. Compared in constant time. If invite mode is on and this is missing, registration fails closed. |

Set `CAVE_RP_ID`/`CAVE_ORIGIN` explicitly in production and behind any
proxy — the Host-header fallback is a localhost convenience, not a
substitute for explicit config.

## Security model

- **Authentication:** WebAuthn passkeys only. No passwords anywhere.
  User verification is required for both registration and sign-in, so a
  stolen device still needs biometrics/PIN.
- **Sessions:** stateless HMAC-signed cookie, `httpOnly`, `SameSite=Lax`,
  `Secure` in production, 7-day expiry. There is no server-side session
  revocation yet — rotating `AUTH_SECRET` invalidates all sessions.
- **Challenges:** 5-minute, single-use (cleared on first verify attempt,
  success or failure), bound to ceremony type and user.
- **Authorization:** `/dashboard` checks the session **server-side** on
  every request. Middleware alone is never the security boundary; every
  future API route / server action must check auth itself.
- **Registration gate:** `CAVE_REGISTRATION_MODE` is `open`, `invite`
  (constant-time invite-code check on both register endpoints), or
  `closed` (sign-in and signed-in add-passkey still work). Production
  defaults to `invite`, and invite mode without `CAVE_INVITE_CODE` fails
  closed. There is still no admin role or per-user invite system, and no
  private/shared data yet — do not run a reachable deployment in `open`
  mode.
- **Headers:** CSP locked to same-origin (Next.js inline bootstrap requires
  `unsafe-inline` for scripts/styles without a nonce pipeline; everything
  else is `'self'`/`'none'`), plus `nosniff`, referrer policy, permissions
  policy, COOP/CORP, and HSTS in production.
- **Rate limiting:** in-memory, per-IP, per-endpoint (30 / 5 min). Single
  instance only; behind a proxy it trusts `x-forwarded-for`.

## Known limits

Read this before deploying anywhere reachable:

1. **File store is local-testing only.** Without `DATABASE_URL`,
   users/credentials live in `.data/cave.json` with atomic writes. It
   will not work correctly on serverless or multi-instance hosting
   (races, ephemeral filesystem). Set `DATABASE_URL` for any real
   deployment: the Postgres backend (`cave_users` / `cave_credentials`,
   unique username, credential-id primary key) is implemented behind the
   same store interface. Losing the database still loses the
   account↔credential mapping — see backups in
   [`docs/deploy.md`](./docs/deploy.md).
2. **No account recovery.** Lose all passkeys for an account and the
   account is gone. Register at least two passkeys (different devices)
   for any account you care about. Recovery flows are future work.
3. **Invite gate is a shared code, no roles.** See security model
   above. Do not put private or shared data behind this until a real
   admin/per-user invite design exists, and close or rotate registration
   after your own account is created.
4. **No session revocation list.** Sign-out clears the cookie; a copied
   cookie stays valid until expiry or `AUTH_SECRET` rotation.
5. **Domain binding.** See "Passkeys are domain-bound" above.
6. **Bots/Grok not connected; alerts not implemented.** BOTS is an honest
   registry (all OFFLINE, with what each needs). Thesis/watchlist/position
   writes and export ship behind server-side auth, validation, rate
   limiting, persistence, and audit logging (actor, coarse device hint,
   per-action request id; idempotency keys + dedupe window on creates;
   export is a field allowlist with no auth/session material). Private
   routes serve `Cache-Control: no-store`. Live portfolio valuation is
   unavailable (no verified price source for arbitrary symbols) — cost
   basis only, never invented prices.

## Data sources (server-side only)

All fetches happen on the server; the browser talks only to Cave. Every
panel carries LIVE / CACHED / OFFLINE + source + `as_of`; failures render
OFFLINE, never stale-as-live.

- **Odds:** Polymarket Gamma API (`gamma-api.polymarket.com`), geopolitics/
  politics/macro favored over sports/longshots, 24h/7d pp deltas, 60s cache.
- **News:** BBC World, NPR, and Al Jazeera RSS, merged newest-first,
  hard cap 8 rows + overflow drawer, text-only (external publisher
  images would leak reader IP / break zero-tracker rule), 300s cache.
- **Markets:** Coinbase Exchange spot/stats/candles (BTC/ETH/PAXG gold
  proxy, labeled as proxy — not spot XAU), 24h change + real hourly
  sparklines, 60s cache.
- **Yields:** US Treasury daily par curve XML (3M–30Y, bp deltas, computed
  2s10s), 1h cache.
- **Brent/WTI/VIX:** FRED daily CSV (no key), obs dates shown, 6h cache;
  renders OFFLINE when FRED throttles.
- **Resilience/map:** USGS earthquake GeoJSON + NWS active alerts
  (`api.weather.gov`), 300s cache.
- **Divergences:** MODEL-labeled derivations from the fetched inputs above
  (distinct MODEL pill, formula/window/source-ids + inspectable inputs
  per row; inference, never a live print; no fabricated scores).
- Rejected after live checks 2026-12-27: Stooq (404), ReliefWeb (403),
  GDELT (stale/noisy), CBOE VIX (Cloudflare), EIA (needs key).

## Roadmap (next slices, in order)

1. Account recovery design; admin/per-user invites beyond the shared
   invite code; session revocation.
2. Alerts (price/odds/hazard thresholds) behind auth + audit.
3. Watchlist live quotes where a verified source covers the symbol.
4. Tactical map geometry as a cached static asset with story zoom/overlay.
5. Grok client behind the auth gate: server-only key, timeout, budget cap,
   cache, structured-output validation, MODEL labeling — decision support,
   not a chat surface.

## Contributing / agents

See [`AGENTS.md`](./AGENTS.md) for the rules that bind human and AI
contributors alike. Short version: no fake data, label everything, secrets
never committed, auth checks server-side on every route/action, agents
propose and humans merge.

## License

Not yet licensed. All rights reserved until a license is added.
