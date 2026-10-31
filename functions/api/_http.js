/**
 * Shared HTTP/body helpers for Pages Functions.
 *
 * Every mutating request goes through `readJson`, which rejects oversized or
 * malformed bodies before a handler can touch D1. The default limit is large
 * enough for the compressed image data URLs used by profile/course uploads.
 */

export const MAX_JSON_BYTES = 3_500_000

export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'HttpError'
    this.status = status
  }
}

/**
 * Read and parse a JSON object with a hard byte limit.
 *
 * @param {Request} request
 * @param {number} [maxBytes]
 * @returns {Promise<Record<string, unknown>>}
 */
export async function readJson(request, maxBytes = MAX_JSON_BYTES) {
  const declared = Number(request.headers.get('content-length') || 0)
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(413, 'Request body is too large.')
  }

  const text = await request.text()
  const size = new TextEncoder().encode(text).byteLength
  if (size > maxBytes) throw new HttpError(413, 'Request body is too large.')
  if (!text.trim()) return {}

  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new HttpError(400, 'Invalid JSON body.')
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'Invalid JSON body.')
  }
  return parsed
}

/**
 * Return a cleaned string, or fail when the raw value exceeds `max` chars.
 * Keeps the existing `clean()` behaviour (strips angle brackets + trims).
 *
 * @param {unknown} value
 * @param {number} max
 * @param {string} label
 * @returns {{ value: string, error?: string }}
 */
export function textField(value, max, label) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (raw.length > max) {
    return { value: raw.slice(0, max), error: `${label} must be ${max} characters or fewer.` }
  }
  return { value: raw.replace(/[<>]/g, '').slice(0, max) }
}
