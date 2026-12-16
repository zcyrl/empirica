/**
 * Board storage accounting helpers (no runtime deps, unit-tested with plain Node).
 *
 * Page uploads must respect the per-teacher board storage cap. The exact figure
 * needs a round trip to the board's Durable Object (`/info`) plus a D1 sum, which
 * made every page upload ~2 network hops slower. The D1 counter
 * (`teacher_sessions.board_bytes`) is kept up to date on every upload, so while a
 * teacher is comfortably below the cap the counter alone is enough; near the cap
 * the exact (Durable Object) check runs as before.
 */

/** Below this share of the cap the D1 counter alone decides. */
export const EXACT_CHECK_RATIO = 0.9

/**
 * Which storage check an upload needs.
 *
 * @param {number | null | undefined} counterTotal  D1 SUM(board_bytes) over ALL the teacher's boards
 *   (including this one); null/undefined when the query failed.
 * @param {number} declared  the upload's Content-Length (0 or less = unknown)
 * @param {number} limit  BOARD_STORAGE_LIMIT_BYTES
 * @returns {'fast' | 'exact'}
 */
export function storageCheckMode(counterTotal, declared, limit) {
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) return 'exact'
  if (typeof counterTotal !== 'number' || !Number.isFinite(counterTotal)) return 'exact'
  if (typeof declared !== 'number' || !Number.isFinite(declared) || declared <= 0) return 'exact'
  const total = Math.max(0, counterTotal)
  return total + declared <= limit * EXACT_CHECK_RATIO ? 'fast' : 'exact'
}
