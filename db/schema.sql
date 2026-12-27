-- Cave user/credential schema (Postgres, e.g. Neon via Vercel).
--
-- The app also creates these tables idempotently on first database use
-- (see SCHEMA_SQL in src/lib/store.ts — keep the two in sync), so applying
-- this file manually is optional. It exists for review, manual provisioning,
-- and future migrations.

CREATE TABLE IF NOT EXISTS cave_users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  display_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT cave_users_username_unique UNIQUE (username)
);

CREATE TABLE IF NOT EXISTS cave_credentials (
  -- base64url WebAuthn credential ID
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  -- base64url COSE public key bytes (public key only; private key never
  -- leaves the user's authenticator)
  public_key TEXT NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0,
  transports TEXT[] NOT NULL DEFAULT '{}',
  device_type TEXT NOT NULL,
  backed_up BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL,
  last_used_at TIMESTAMPTZ,
  CONSTRAINT cave_credentials_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS cave_credentials_user_id_idx
  ON cave_credentials (user_id);
