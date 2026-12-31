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

-- Venture write layer (thesis / watchlist / positions / audit). Every row
-- is owned by one user; all queries scope by user_id. Idempotent only:
-- CREATE TABLE/INDEX IF NOT EXISTS, no destructive DDL.

CREATE TABLE IF NOT EXISTS cave_thesis (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  conviction INT NOT NULL DEFAULT 3,
  horizon TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cave_thesis_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE,
  CONSTRAINT cave_thesis_conviction_range
    CHECK (conviction >= 1 AND conviction <= 5)
);

CREATE INDEX IF NOT EXISTS cave_thesis_user_id_idx
  ON cave_thesis (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS cave_watchlist (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cave_watchlist_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE,
  CONSTRAINT cave_watchlist_user_symbol_unique UNIQUE (user_id, symbol)
);

CREATE INDEX IF NOT EXISTS cave_watchlist_user_id_idx
  ON cave_watchlist (user_id, symbol);

CREATE TABLE IF NOT EXISTS cave_positions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  quantity NUMERIC NOT NULL DEFAULT 0,
  -- cost_basis is per-unit cost as entered by the user (not a live price)
  cost_basis NUMERIC NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cave_positions_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE,
  CONSTRAINT cave_positions_nonnegative
    CHECK (quantity >= 0 AND cost_basis >= 0)
);

CREATE INDEX IF NOT EXISTS cave_positions_user_id_idx
  ON cave_positions (user_id, symbol);

CREATE TABLE IF NOT EXISTS cave_audit (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  -- actor username, coarse UA family, per-action correlation id
  actor TEXT,
  actor_id TEXT,
  device_hint TEXT,
  request_id TEXT,
  summary TEXT,
  payload_hash TEXT,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cave_audit_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE
);

-- Audit metadata columns for databases created before they existed.
ALTER TABLE cave_audit ADD COLUMN IF NOT EXISTS actor TEXT;
ALTER TABLE cave_audit ADD COLUMN IF NOT EXISTS actor_id TEXT;
ALTER TABLE cave_audit ADD COLUMN IF NOT EXISTS device_hint TEXT;
ALTER TABLE cave_audit ADD COLUMN IF NOT EXISTS request_id TEXT;
ALTER TABLE cave_audit ADD COLUMN IF NOT EXISTS summary TEXT;
ALTER TABLE cave_audit ADD COLUMN IF NOT EXISTS payload_hash TEXT;
ALTER TABLE cave_audit ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
ALTER TABLE cave_thesis ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
ALTER TABLE cave_watchlist ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
ALTER TABLE cave_positions ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

-- Idempotency: one row per (user, key) on entities and audit alike.
CREATE UNIQUE INDEX IF NOT EXISTS cave_thesis_user_idem_idx
  ON cave_thesis (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS cave_watchlist_user_idem_idx
  ON cave_watchlist (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS cave_positions_user_idem_idx
  ON cave_positions (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS cave_audit_user_idem_idx
  ON cave_audit (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS cave_audit_user_id_idx
  ON cave_audit (user_id, created_at DESC);

-- Seat ledger. Also created on first ledger use (src/lib/ledger.ts).
-- Notes and prints are the person's own words. Tape pins are append-only
-- copies of feeds Cave had already fetched. Prints have no score column.

CREATE TABLE IF NOT EXISTS cave_notes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT cave_notes_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS cave_notes_user_idx
  ON cave_notes (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS cave_prints (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  label TEXT NOT NULL,
  market TEXT NOT NULL,
  side TEXT NOT NULL,
  size TEXT NOT NULL,
  unit TEXT NOT NULL,
  observed_at TIMESTAMPTZ NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT cave_prints_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE,
  CONSTRAINT cave_prints_side_check CHECK (side IN ('YES', 'NO', 'UNKNOWN')),
  CONSTRAINT cave_prints_unit_check CHECK (unit IN ('USDC', 'SHARES'))
);

CREATE INDEX IF NOT EXISTS cave_prints_user_idx
  ON cave_prints (user_id, observed_at DESC);

CREATE TABLE IF NOT EXISTS cave_tape (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  pinned_at TIMESTAMPTZ NOT NULL,
  payload JSONB NOT NULL,
  CONSTRAINT cave_tape_user_fk
    FOREIGN KEY (user_id) REFERENCES cave_users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS cave_tape_user_idx
  ON cave_tape (user_id, pinned_at DESC);
