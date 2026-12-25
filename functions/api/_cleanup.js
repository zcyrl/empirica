/**
 * Daily removal of rows that no longer mean anything, so the free 500 MB
 * database is spent on real data. Run by jobs-worker/.
 */

const DAY_MS = 24 * 60 * 60 * 1000

/** Each statement takes ?1 = now (ms). Every one deletes only expired rows. */
export const EXPIRED_ROW_SQL = [
  'DELETE FROM sessions WHERE expires_at < ?1',
  'DELETE FROM password_resets WHERE expires_at < ?1',
  'DELETE FROM magic_links WHERE expires_at < ?1',
  'DELETE FROM email_verification_codes WHERE expires_at < ?1',
  'DELETE FROM admin_signin_links WHERE expires_at < ?1',
  'DELETE FROM admin_stepup WHERE expires_at < ?1',
  'DELETE FROM live_join_requests WHERE expires_at < ?1',
  // `upvote:` keys are a permanent "already voted" record, not a rate limit.
  `DELETE FROM rate_limits WHERE window_start < ?1 - ${7 * DAY_MS} AND key NOT LIKE 'upvote:%'`,
]

/** @returns {Promise<number>} rows removed */
export async function purgeExpiredRows(env, now = Date.now()) {
  let removed = 0
  for (const sql of EXPIRED_ROW_SQL) {
    try {
      const stmt = env.DB.prepare(sql).bind(now)
      removed += (await stmt.run()).meta.changes ?? 0
    } catch (err) {
      console.error('cleanup step failed:', sql, err)
    }
  }
  return removed
}
