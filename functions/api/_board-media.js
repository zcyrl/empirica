/**
 * Board voice/camera provider choice and routing helpers (no runtime deps, so
 * they are unit-tested with plain Node).
 */

const MEDIA_RE = /^\/api\/boards\/\d+\/media\/[a-z]+$/

/**
 * Voice/camera signalling is rate-limited in memory by the board's Durable
 * Object, so it skips the D1 write limiter (a class would otherwise cost
 * thousands of D1 writes an hour).
 *
 * @param {string} path
 * @param {string} method
 */
export const isBoardMediaCall = (path, method) => method === 'POST' && MEDIA_RE.test(path)

/**
 * Which voice provider a board uses. BOARD_MEDIA_PROVIDER picks the preferred
 * one ("cloudflare" unless it says "livekit"); if that one is not configured
 * the other is used; with neither, voice is off (the board still works).
 *
 * @param {string | undefined} wanted
 * @param {boolean} cloudflareReady
 * @param {boolean} livekitReady
 * @returns {'cloudflare' | 'livekit' | null}
 */
export function pickMediaProvider(wanted, cloudflareReady, livekitReady) {
  /** @type {'cloudflare' | 'livekit'} */
  const prefer = String(wanted || '').trim().toLowerCase() === 'livekit' ? 'livekit' : 'cloudflare'
  const ready = { cloudflare: !!cloudflareReady, livekit: !!livekitReady }
  if (ready[prefer]) return prefer
  const other = prefer === 'cloudflare' ? 'livekit' : 'cloudflare'
  return ready[other] ? other : null
}
