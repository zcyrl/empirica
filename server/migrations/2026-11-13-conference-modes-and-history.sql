-- Migration: External vs Empirica conference modes, default external meeting link,
-- session provider + host-absence tracking for 15-minute auto-stop and session history.
--
-- Revertable: additive columns only with safe defaults ('empirica'). Existing
-- Teacher Rooms, courses, and LiveKit sessions continue operating seamlessly.

ALTER TABLE teachers ADD COLUMN conference_mode TEXT NOT NULL DEFAULT 'empirica';
ALTER TABLE teachers ADD COLUMN external_meet_url_enc TEXT;
ALTER TABLE teachers ADD COLUMN external_provider TEXT;

ALTER TABLE teacher_plan_history ADD COLUMN conference_mode TEXT DEFAULT 'empirica';

ALTER TABLE room_plan_payments ADD COLUMN conference_mode TEXT NOT NULL DEFAULT 'empirica';

ALTER TABLE teacher_sessions ADD COLUMN host_last_seen_at INTEGER;
ALTER TABLE teacher_sessions ADD COLUMN host_left_at INTEGER;
ALTER TABLE teacher_sessions ADD COLUMN ended_reason TEXT;
ALTER TABLE teacher_sessions ADD COLUMN provider TEXT NOT NULL DEFAULT 'empirica';
