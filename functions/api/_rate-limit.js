/**
 * Shared D1-backed rate limiter.
 *
 * The existing `rate_limits` table is reused so no KV namespace is required.
 * Keys are namespaced by action + identity, e.g. `feedback:user:<id>:hour`.
 */

/**
 * Best-effort client IP. Cloudflare always sets CF-Connecting-IP in production;
 * the forwarded header is only a local-dev fallback.
 *
 * @param {Request} request
 * @returns {string}
 */
export function clientIp(request) {
  return (
    request.headers.get('CF-Connecting-IP') ??
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ??
    'unknown'
  )
}

/**
 * Consume one unit from a fixed window. Returns false when the limit is hit.
 *
 * The read-modify-write is done in a single UPSERT so concurrent requests
 * cannot slip past the limit between a SELECT and an UPDATE. The counter is
 * capped at `limit + 1` so a sustained flood cannot grow it without bound.
 *
 * @param {{ DB: D1Database }} env
 * @param {string} key
 * @param {number} limit
 * @param {number} windowMs
 * @returns {Promise<boolean>}
 */
export async function checkRate(env, key, limit, windowMs) {
  const now = Date.now()
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, count, window_start)
     VALUES (?1, 1, ?2)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE
         WHEN ?2 - rate_limits.window_start >= ?3 THEN 1
         ELSE MIN(rate_limits.count + 1, ?4)
       END,
       window_start = CASE
         WHEN ?2 - rate_limits.window_start >= ?3 THEN ?2
         ELSE rate_limits.window_start
       END
     RETURNING count`,
  )
    .bind(key, now, windowMs, limit + 1)
    .first()

  return (row?.count ?? limit + 1) <= limit
}

/**
 * Apply several rate-limit rules in order. Fails on the first exceeded rule.
 *
 * @param {{ DB: D1Database }} env
 * @param {Array<{ key: string, limit: number, windowMs: number }>} rules
 * @returns {Promise<boolean>}
 */
export async function checkRates(env, rules) {
  for (const rule of rules) {
    if (!(await checkRate(env, rule.key, rule.limit, rule.windowMs))) return false
  }
  return true
}

/** Remove stale fixed-window counters. Safe to call from a maintenance script. */
export async function purgeRateLimits(env, olderThanMs = 7 * 24 * 60 * 60 * 1000) {
  await env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?1')
    .bind(Date.now() - olderThanMs)
    .run()
}
