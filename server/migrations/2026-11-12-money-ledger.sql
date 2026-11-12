-- Money ledger: one append-only record for every pound that moves through or
-- around Empirica (student → teacher course payments, teacher → platform room
-- plans, client → therapist sessions, platform expenses, refunds, adjustments).
--
--   npx wrangler d1 execute empirica --local  --file=server/migrations/2026-11-12-money-ledger.sql
--   npx wrangler d1 execute empirica --remote --file=server/migrations/2026-11-12-money-ledger.sql
--
-- Fresh installs get the same tables from server/schema.sql.
-- Amounts are integer piastres (1 EGP = 100) so totals are exact.

CREATE TABLE IF NOT EXISTS ledger_entries (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ref          TEXT NOT NULL UNIQUE,              -- public reference, e.g. LG-7K4Q9M2X
  kind         TEXT NOT NULL,                     -- course_payment | plan_payment | therapy_payment | refund | expense | income | adjustment | payout
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency     TEXT NOT NULL DEFAULT 'EGP',
  from_type    TEXT NOT NULL,                     -- student | teacher | therapist | platform | external
  from_id      TEXT,
  from_label   TEXT NOT NULL,
  to_type      TEXT NOT NULL,
  to_id        TEXT,
  to_label     TEXT NOT NULL,
  method       TEXT NOT NULL DEFAULT 'manual',    -- instapay | manual | cash | bank_transfer | card | wallet | other
  status       TEXT NOT NULL DEFAULT 'pending',   -- pending | confirmed | rejected | refunded | void
  source_type  TEXT,                              -- what created it (idempotency key with source_id)
  source_id    TEXT,
  reference    TEXT,                              -- external transaction reference (e.g. InstaPay note code)
  course_id    INTEGER,
  teacher_id   INTEGER,
  note         TEXT,
  created_by   TEXT,                              -- user id, or 'system'
  occurred_at  INTEGER NOT NULL,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_source ON ledger_entries(source_type, source_id, kind)
  WHERE source_type IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ledger_occurred ON ledger_entries(occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_from ON ledger_entries(from_type, from_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_to ON ledger_entries(to_type, to_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_status ON ledger_entries(status, occurred_at DESC);

-- Every status change, with who did it and why.
CREATE TABLE IF NOT EXISTS ledger_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id    INTEGER NOT NULL REFERENCES ledger_entries(id),
  from_status TEXT,
  to_status   TEXT NOT NULL,
  actor_id    TEXT,
  note        TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_events_entry ON ledger_events(entry_id, created_at);

-- Append-only: money records are never deleted, and the amount, parties and
-- dates of a record can never be edited. Corrections are new entries
-- (refund / adjustment) or a status change, which is logged in ledger_events.
CREATE TRIGGER IF NOT EXISTS ledger_entries_no_delete
BEFORE DELETE ON ledger_entries
BEGIN
  SELECT RAISE(ABORT, 'ledger entries are append-only');
END;

CREATE TRIGGER IF NOT EXISTS ledger_entries_immutable
BEFORE UPDATE OF ref, kind, amount_minor, currency, from_type, from_id, to_type, to_id, occurred_at, created_at, source_type, source_id
ON ledger_entries
BEGIN
  SELECT RAISE(ABORT, 'ledger amounts and parties cannot be changed');
END;

CREATE TRIGGER IF NOT EXISTS ledger_events_no_delete
BEFORE DELETE ON ledger_events
BEGIN
  SELECT RAISE(ABORT, 'ledger events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS ledger_events_no_update
BEFORE UPDATE ON ledger_events
BEGIN
  SELECT RAISE(ABORT, 'ledger events are append-only');
END;

-- Step-up unlock for the admin money dashboard: the admin re-enters their
-- password and this session may read money data for 15 minutes.
CREATE TABLE IF NOT EXISTS admin_stepup (
  session_id TEXT PRIMARY KEY,                    -- SHA-256 of the session cookie (sessions.id)
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope      TEXT NOT NULL DEFAULT 'money',
  expires_at INTEGER NOT NULL
);
