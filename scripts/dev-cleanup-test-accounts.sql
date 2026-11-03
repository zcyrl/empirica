-- DEV-ONLY cleanup for black-box test accounts test-a/test-b.
-- Deletes the accounts and everything they could have created.
DELETE FROM sessions WHERE user_id IN ('76846e39-25dd-4106-a26f-bfaa8f6c8aaf','1ac9ccf9-f7da-4d95-817a-5184b29484f9');
DELETE FROM password_resets WHERE user_id IN ('76846e39-25dd-4106-a26f-bfaa8f6c8aaf','1ac9ccf9-f7da-4d95-817a-5184b29484f9');
DELETE FROM magic_links WHERE user_id IN ('76846e39-25dd-4106-a26f-bfaa8f6c8aaf','1ac9ccf9-f7da-4d95-817a-5184b29484f9');
DELETE FROM enrollments WHERE user_id IN ('76846e39-25dd-4106-a26f-bfaa8f6c8aaf','1ac9ccf9-f7da-4d95-817a-5184b29484f9');
DELETE FROM lesson_progress WHERE user_id IN ('76846e39-25dd-4106-a26f-bfaa8f6c8aaf','1ac9ccf9-f7da-4d95-817a-5184b29484f9');
DELETE FROM watch_positions WHERE user_id IN ('76846e39-25dd-4106-a26f-bfaa8f6c8aaf','1ac9ccf9-f7da-4d95-817a-5184b29484f9');
DELETE FROM feedback WHERE user_id IN ('76846e39-25dd-4106-a26f-bfaa8f6c8aaf','1ac9ccf9-f7da-4d95-817a-5184b29484f9');
DELETE FROM live_join_requests WHERE user_id IN ('76846e39-25dd-4106-a26f-bfaa8f6c8aaf','1ac9ccf9-f7da-4d95-817a-5184b29484f9');
DELETE FROM therapy_requests WHERE user_id IN ('76846e39-25dd-4106-a26f-bfaa8f6c8aaf','1ac9ccf9-f7da-4d95-817a-5184b29484f9');
UPDATE therapy_slots SET booked_by = NULL WHERE booked_by IN ('76846e39-25dd-4106-a26f-bfaa8f6c8aaf','1ac9ccf9-f7da-4d95-817a-5184b29484f9');
DELETE FROM rate_limits WHERE key IN ('login:em:test-a@example.invalid','login:em:test-b@example.invalid');
DELETE FROM users WHERE id IN ('76846e39-25dd-4106-a26f-bfaa8f6c8aaf','1ac9ccf9-f7da-4d95-817a-5184b29484f9');
