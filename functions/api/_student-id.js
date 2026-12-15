/**
 * Stable public user IDs (stored in users.student_code).
 *
 * The ID is derived from the user's random UUID, so it is stable, unique in
 * practice, and does not expose the database id directly. It is a label for
 * support and video watermarks, not a password or an authentication factor.
 *
 * Format: EMP-<level>-XXXX-XXXX-XXXX (12 Crockford Base32 characters = 60
 * bits), where <level> is the account level at issue: ADM, STU, TEA or THE.
 * The suffix never changes for an account; when the level changes only the
 * segment is rewritten (see retitleStudentCode), so a User ID quoted from an
 * old recording still matches by its suffix.
 * Crockford Base32 omits I, L, O and U so the ID is hard to misread.
 *
 * Legacy IDs (EMP-XXXX-XXXX-XXXX, issued before level segments) are accepted
 * by isStudentCode and retitled in place by ensureStudentCode / the
 * user-id-levels migration.
 */

export const STUDENT_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const STUDENT_CODE_LENGTH = 12

/** Account level -> the segment embedded in its User ID. */
export const LEVEL_SEGMENTS = { admin: 'ADM', student: 'STU', teacher: 'TEA', therapist: 'THE' }

/**
 * @param {string | null | undefined} role users.role
 * @param {number | boolean | null | undefined} isAdmin users.is_admin
 * @returns {string} one of ADM, STU, TEA, THE
 */
export function levelSegment(role, isAdmin) {
  if (isAdmin === 1 || isAdmin === true) return LEVEL_SEGMENTS.admin
  return LEVEL_SEGMENTS[role] ?? LEVEL_SEGMENTS.student
}

const encoder = new TextEncoder()
const SUFFIX = '[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}'
const USER_ID_RE = new RegExp(`^EMP-(?:ADM|STU|TEA|THE)-${SUFFIX}$`)
const LEGACY_ID_RE = new RegExp(`^EMP-${SUFFIX}$`)

/**
 * @param {string} id users.id (a UUID)
 * @param {string} [segment] level segment (see levelSegment); defaults to STU
 * @returns {Promise<string>}
 */
export async function studentCodeForId(id, segment = LEVEL_SEGMENTS.student) {
  if (typeof id !== 'string' || !id) throw new Error('A user id is required.')
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', encoder.encode(`student:${id}`)),
  )
  let out = ''
  for (let i = 0; i < STUDENT_CODE_LENGTH; i++) {
    out += STUDENT_CODE_ALPHABET[digest[i] % STUDENT_CODE_ALPHABET.length]
  }
  return `EMP-${segment}-${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`
}

/**
 * Rewrite the level segment of an existing User ID (or add one to a legacy
 * ID), keeping the suffix untouched. Returns the input unchanged if it is
 * not a recognised ID.
 *
 * @param {string} code an existing User ID (current or legacy format)
 * @param {string} segment level segment to embed
 * @returns {string}
 */
export function retitleStudentCode(code, segment) {
  if (typeof code !== 'string') return code
  const m = code.match(new RegExp(`^EMP-(?:(?:ADM|STU|TEA|THE)-)?(${SUFFIX})$`))
  return m ? `EMP-${segment}-${m[1]}` : code
}

/** @param {unknown} value */
export function isStudentCode(value) {
  return typeof value === 'string' && (USER_ID_RE.test(value) || LEGACY_ID_RE.test(value))
}
