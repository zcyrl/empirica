/**
 * Invite links and signed share links.
 *
 * Invite: lets any signed-in account *ask* to join one board session (or one
 * teacher's live class) without being enrolled. They still wait in the waiting
 * room until the teacher admits them, and are shown to the teacher as a guest.
 *
 *   token = <exp36>.<base64url(HMAC(K, "invite|scope|nonce|exp"))>
 *
 *   - K is derived from TOKEN_ENC_KEY (never stored, never sent).
 *   - `nonce` is random per scope and stored in D1; resetting the link replaces
 *     it, which kills every old link and every grant made with it.
 *   - `exp` makes leaked links die on their own (boards 7 days, live 48 h).
 *   - Using a valid token records a grant (user, scope, nonce). Access checks
 *     look at the grant, so the token is needed only once.
 *
 * Share: a link for people who already have access, with a WhatsApp preview.
 *   k = base64url(HMAC(K, "share|kind|id"))[0..22]
 * Without a valid `k` (or invite) the public preview page shows no session
 * details, so session ids cannot be enumerated to learn titles or teachers.
 */

const enc = new TextEncoder()

export const BOARD_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const LIVE_INVITE_TTL_MS = 48 * 60 * 60 * 1000
export const LIVE_GRANT_TTL_MS = 12 * 60 * 60 * 1000
const SCOPE_RE = /^(board|live):[1-9]\d{0,11}$/
const TOKEN_RE = /^[0-9a-z]{1,12}\.[A-Za-z0-9_-]{43}$/

/** @param {Uint8Array} bytes */
const b64url = (bytes) => {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Constant-time string comparison. @param {string} a @param {string} b */
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** The server secret invites are derived from, or null when not configured. @param {{TOKEN_ENC_KEY?: string}} env */
export const inviteSecret = (env) => {
  const s = (env.TOKEN_ENC_KEY || '').trim()
  return s.length >= 16 ? s : null
}

/** @param {string} secret @param {string} message */
async function hmac(secret, message) {
  const keyBytes = await crypto.subtle.digest('SHA-256', enc.encode(`empirica-invite-v1:${secret}`))
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)))
}

export const isScope = (/** @type {string} */ scope) => SCOPE_RE.test(scope)

/** @param {string} secret @param {string} scope @param {string} nonce @param {number} expMs */
export async function signInvite(secret, scope, nonce, expMs) {
  const exp = Math.floor(expMs / 1000).toString(36)
  return `${exp}.${b64url(await hmac(secret, `invite|${scope}|${nonce}|${exp}`))}`
}

/**
 * @param {string} secret @param {string} scope @param {string} nonce @param {string} token @param {number} [now]
 * @returns {Promise<{ ok: true, expMs: number } | { ok: false, reason: 'malformed' | 'expired' | 'invalid' }>}
 */
export async function verifyInvite(secret, scope, nonce, token, now = Date.now()) {
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return { ok: false, reason: 'malformed' }
  const [exp, sig] = token.split('.')
  const expMs = parseInt(exp, 36) * 1000
  if (!Number.isFinite(expMs)) return { ok: false, reason: 'malformed' }
  const expected = b64url(await hmac(secret, `invite|${scope}|${nonce}|${exp}`))
  // Check the signature before the expiry so a forged token never learns more.
  if (!safeEqual(sig, expected)) return { ok: false, reason: 'invalid' }
  if (expMs <= now) return { ok: false, reason: 'expired' }
  return { ok: true, expMs }
}

/** @param {string} secret @param {'board'|'live'|'external'} kind @param {number|string} id */
export async function shareSig(secret, kind, id) {
  return b64url(await hmac(secret, `share|${kind}|${id}`)).slice(0, 22)
}

/** @param {string} secret @param {'board'|'live'|'external'} kind @param {number|string} id @param {unknown} k */
export async function verifyShareSig(secret, kind, id, k) {
  if (typeof k !== 'string' || k.length !== 22) return false
  return safeEqual(k, await shareSig(secret, kind, id))
}

const randomNonce = () => b64url(crypto.getRandomValues(new Uint8Array(18)))

/* ───────────────────────── D1 ───────────────────────── */

/** Current nonce for a scope, creating one on first use. @param {any} env @param {string} scope @param {string|null} userId */
export async function inviteNonce(env, scope, userId) {
  const row = await env.DB.prepare('SELECT nonce FROM session_invites WHERE scope = ?1').bind(scope).first()
  if (row?.nonce) return /** @type {string} */ (row.nonce)
  const nonce = randomNonce()
  await env.DB.prepare(
    'INSERT INTO session_invites (scope, nonce, created_at, created_by) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (scope) DO NOTHING',
  )
    .bind(scope, nonce, Date.now(), userId)
    .run()
  const again = await env.DB.prepare('SELECT nonce FROM session_invites WHERE scope = ?1').bind(scope).first()
  return /** @type {string} */ (again.nonce)
}

/** Kill every link and grant for a scope. @param {any} env @param {string} scope @param {string|null} userId */
export async function resetInvite(env, scope, userId) {
  const nonce = randomNonce()
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO session_invites (scope, nonce, created_at, created_by) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (scope) DO UPDATE SET nonce = ?2, created_at = ?3, created_by = ?4',
    ).bind(scope, nonce, Date.now(), userId),
    env.DB.prepare('DELETE FROM session_invite_grants WHERE scope = ?1').bind(scope),
  ])
  return nonce
}

/** Forget a scope entirely (session deleted). @param {any} env @param {string} scope */
export async function dropInvite(env, scope) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM session_invites WHERE scope = ?1').bind(scope),
    env.DB.prepare('DELETE FROM session_invite_grants WHERE scope = ?1').bind(scope),
  ])
}

/**
 * Record that a user holds a valid invite for a scope.
 * @param {any} env @param {string} scope @param {string} userId @param {number|null} expiresAt
 */
export async function grantInvite(env, scope, userId, nonce, expiresAt) {
  await env.DB.prepare(
    `INSERT INTO session_invite_grants (scope, user_id, nonce, granted_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT (scope, user_id) DO UPDATE SET nonce = ?3, granted_at = ?4, expires_at = ?5`,
  )
    .bind(scope, userId, nonce, Date.now(), expiresAt)
    .run()
}

/** Does this user hold a current invite grant? Never throws (missing table = no). @param {any} env @param {string} scope @param {string} userId */
export async function hasInviteGrant(env, scope, userId) {
  try {
    const row = await env.DB.prepare(
      `SELECT 1 AS ok FROM session_invite_grants g JOIN session_invites i ON i.scope = g.scope
       WHERE g.scope = ?1 AND g.user_id = ?2 AND g.nonce = i.nonce AND (g.expires_at IS NULL OR g.expires_at > ?3)`,
    )
      .bind(scope, userId, Date.now())
      .first()
    return !!row
  } catch {
    return false
  }
}
