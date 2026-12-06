-- Track one-time onboarding popups/tutorials across subscriptions and new student logins.
ALTER TABLE teachers ADD COLUMN welcome_seen_started_at INTEGER;
ALTER TABLE users ADD COLUMN student_tour_done_at INTEGER;
