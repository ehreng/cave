# Deploying Cave to cave.82083.net

Target: **Vercel** (Next.js hosting) + **Neon Postgres** (via the Vercel
marketplace) on the custom domain **cave.82083.net**, for mobile + desktop
passkey testing.

> **Passkeys are domain-bound.** Credentials created on
> `cave.82083.net` only work on `cave.82083.net` (RP ID
> `cave.82083.net`). Localhost passkeys will not work here, and moving to
> a different domain later orphans every registered credential. This
> domain choice is effectively permanent for existing accounts.

## Why Postgres is required here

Vercel functions run on an ephemeral, per-instance filesystem. The
file-based store (`.data/cave.json`) is for local testing only and will
not persist there. When `DATABASE_URL` is set, Cave uses Postgres
(`db/schema.sql`, created idempotently on first use); without it, Cave
falls back to the file store. Production must set `DATABASE_URL`.

## 1. Import the repo into Vercel

1. In Vercel: **Add New → Project → Import** `ehreng/cave`.
2. Framework preset: Next.js (auto-detected). Root directory: repo root.
   Build/install commands: defaults (`npm run build` / `npm install`).
3. Do not deploy to a public production URL with open registration — set
   the env vars in step 3 first, or deploy and immediately set them
   before sharing the URL. Production defaults to invite mode, so an
   unconfigured deployment fails closed rather than opening registration.

## 2. Add Neon Postgres

1. In the Vercel project: **Storage / Marketplace → Neon** → create a
   database and connect it to this project.
2. Neon/Vercel injects `DATABASE_URL` (and related vars) into the
   project env. Prefer the **pooled** connection string (host containing
   `-pooler`) for serverless; the app also caps its own pool at 5
   connections per instance.
3. No manual migration is required for testing: tables
   (`cave_users`, `cave_credentials`) are created idempotently on first
   database use. `db/schema.sql` is the same schema for review or manual
   provisioning.

## 3. Environment variables (Production)

Set in Vercel project → Settings → Environment Variables:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Set by the Neon integration (pooled string). Do not paste it into chat, issues, or the repo. |
| `AUTH_SECRET` | Long random value. Generate locally: `openssl rand -base64 48`. Rotating it invalidates all sessions and challenges. |
| `CAVE_RP_ID` | `cave.82083.net` |
| `CAVE_ORIGIN` | `https://cave.82083.net` |
| `CAVE_REGISTRATION_MODE` | `invite` for first deploy (see step 6). |
| `CAVE_INVITE_CODE` | A long random code only you know, e.g. `openssl rand -base64 24`. Required in invite mode; if missing, registration fails closed with a server error. Never commit it. |

Notes:

- `CAVE_RP_ID` / `CAVE_ORIGIN` must match the domain exactly, or every
  passkey ceremony fails verification.
- Preview deployments get different hostnames; passkeys registered on
  `cave.82083.net` will not work on preview URLs, and vice versa. Test
  passkeys on the production domain only.

## 4. Custom domain + DNS

1. Vercel project → Settings → Domains → Add **`cave.82083.net`**.
2. At the DNS provider for `82083.net`, add the record Vercel asks for.
   For a subdomain this is normally:

   | Type | Name | Value | TTL |
   | --- | --- | --- | --- |
   | CNAME | `cave` | `cname.vercel-dns.com` | 300 (or provider default) |

   If Vercel shows a different target/value, use exactly what it shows.
3. Wait for DNS propagation and TLS certificate issuance (Vercel issues
   it automatically once DNS resolves). Until the certificate is live,
   passkey ceremonies will fail — the site must be a secure context on
   the real domain. A LAN IP or plain HTTP will never work for WebAuthn.
4. Verify `https://cave.82083.net` loads with a valid certificate before
   testing passkeys.

## 5. Test matrix (mobile + desktop)

Run in order, on the real domain:

1. **Phone, create account:** open `https://cave.82083.net`, enter a
   username + invite code, **Create account + passkey**, approve with
   Face ID / fingerprint / device PIN. Expect: land on `/dashboard`,
   panels labeled `OFFLINE`.
2. **Phone, wrong invite code:** sign out, try creating a second account
   with a wrong code. Expect: clear rejection, no account created.
3. **Phone, usernameless sign-in:** sign out, **Sign in with passkey
   (no username)**. Expect: browser offers the Cave passkey, dashboard
   loads.
4. **Desktop, add second passkey:** sign in on desktop (username flow,
   or synced passkey if your platform syncs it), then **Add passkey
   (another device)** and register the desktop authenticator. This is
   also your recovery insurance — there is no account recovery yet.
5. **Desktop, usernameless sign-in:** sign out, sign back in with no
   username.
6. **Signed-out lock:** signed out, open `/dashboard` directly. Expect:
   redirect to sign-in.
7. **Persistence:** redeploy (or wait for a cold start) and sign in
   again. Expect: account and passkeys still work — this proves
   Postgres, not the ephemeral filesystem, is holding the data.

If a ceremony fails, check in this order: TLS valid on the exact
domain → `CAVE_RP_ID`/`CAVE_ORIGIN` exact match → `AUTH_SECRET` set →
`DATABASE_URL` set (pooled) → registration mode/invite code.

## 6. Lock registration down

Once your account exists and has **two** passkeys registered:

- Set `CAVE_REGISTRATION_MODE=closed` and redeploy, **or** keep
  `invite` and rotate `CAVE_INVITE_CODE` to a fresh value you do not
  share.
- Sign-in and signed-in add-passkey keep working in both modes; only
  new-account creation is gated.

Do not leave a reachable deployment in `open` mode. Open registration
gives per-user isolation only — no roles, no recovery, no private data
features until an admin/invite design beyond this gate exists.

## Rollback

- **Bad deploy:** Vercel → Deployments → previous deployment → Promote /
  Instant Rollback. Passkey credentials are unaffected (they live in
  Postgres + on devices, not in the deployment).
- **Bad env change:** fix the variable and redeploy; env changes only
  take effect on a new deployment.
- **Leaked invite code:** rotate `CAVE_INVITE_CODE` (or set mode to
  `closed`) and redeploy.
- **Leaked `AUTH_SECRET`:** rotate it and redeploy. All sessions and
  in-flight challenges are invalidated; users sign in again with their
  passkeys.
- **Domain/DNS mistake:** fix the CNAME; do not "fix" it by changing
  `CAVE_RP_ID` to another domain unless you accept orphaning every
  registered passkey.

## Backups

- Neon provides point-in-time restore / branching depending on plan;
  check the retention window on your plan before relying on it.
- The credential table contains **public keys only** — a database leak
  does not leak passkey private keys — but losing the database loses
  the account↔credential mapping, and there is no recovery flow yet.
  Treat database backups as account-critical.

## Cost note

Testing fits free tiers: Vercel Hobby (custom domain + TLS included)
and Neon free Postgres are **$0/month** at this scale. Caveats: Hobby
is for personal/non-commercial use — commercial use needs Vercel Pro
(~$20/seat/month at time of writing) — and Neon free-tier storage /
compute limits apply. Verify current pricing before budgeting; do not
treat these numbers as permanent.
