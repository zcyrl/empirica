/**
 * Stable public student IDs.
 *
 * The ID is derived from the user's random UUID, so it is stable, unique in
 * practice, and does not expose the database id directly. It is a label for
 * support and video watermarks, not a password or an authentication factor.
 *
 * Format: EMP-XXXX-XXXX-XXXX (12 Crockford Base32 characters = 60 bits).
 * Crockford Base32 omits I, L, O and U so the ID is hard to misread.
 */

export const STUDENT_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const STUDENT_CODE_LENGTH = 12

const encoder = new TextEncoder()

/**
 * @param {string} id users.id (a UUID)
 * @returns {Promise<string>}
 */
export async function studentCodeForId(id) {
  if (typeof id !== 'string' || !id) throw new Error('A user id is required.')
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', encoder.encode(`student:${id}`)),
  )
  let out = ''
  for (let i = 0; i < STUDENT_CODE_LENGTH; i++) {
    out += STUDENT_CODE_ALPHABET[digest[i] % STUDENT_CODE_ALPHABET.length]
  }
  return `EMP-${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`
}

/** @param {unknown} value */
export function isStudentCode(value) {
  return (
    typeof value === 'string' &&
    /^EMP-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/.test(value)
  )
}
