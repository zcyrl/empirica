-- Invite links for board sessions and live video classes.
-- An invite token is HMAC(server key, scope|nonce|expiry); only the nonce is
-- stored. Resetting the link replaces the nonce, which invalidates every token
-- and every grant made with the old one.

CREATE TABLE IF NOT EXISTS session_invites (
  scope       TEXT PRIMARY KEY,          -- 'board:<teacher_sessions.id>' | 'live:<teachers.id>'
  nonce       TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  created_by  TEXT
);

-- Who has used a valid invite. Valid only while `nonce` matches the scope's
-- current nonce and (for live classes) before `expires_at`.
CREATE TABLE IF NOT EXISTS session_invite_grants (
  scope       TEXT NOT NULL,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  nonce       TEXT NOT NULL,
  granted_at  INTEGER NOT NULL,
  expires_at  INTEGER,                   -- NULL = for the life of the session (boards)
  PRIMARY KEY (scope, user_id)
);
CREATE INDEX IF NOT EXISTS idx_invite_grants_user ON session_invite_grants(user_id);
