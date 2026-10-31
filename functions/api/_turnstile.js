/**
 * Cloudflare Turnstile server-side verification.
 *
 * Set the secret with:
 *   npx wrangler pages secret put TURNSTILE_SECRET --project-name empirica
 *
 * The site key is public and lives in the frontend build env / config.
 */

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'

function isLocalRequest(request) {
  try {
    const url = new URL(request.url)
    return (
      url.hostname === 'localhost' ||
      url.hostname === '127.0.0.1' ||
      url.hostname === '[::1]' ||
      url.hostname === '::1'
    )
  } catch {
    return false
  }
}

/**
 * Verify a Turnstile token against Cloudflare.
 *
 * Fails closed when the secret is missing in production. Local development is
 * allowed through so `wrangler pages dev` keeps working without a secret.
 *
 * @param {Request} request
 * @param {{ TURNSTILE_SECRET?: string }} env
 * @param {unknown} token
 * @param {string} [expectedAction]
 * @returns {Promise<{ success: boolean, skipped?: boolean, error?: string }>}
 */
export async function verifyTurnstile(request, env, token, expectedAction) {
  const secret = (env.TURNSTILE_SECRET || '').trim()

  if (!secret) {
    if (isLocalRequest(request)) return { success: true, skipped: true }
    return { success: false, error: 'CAPTCHA is not configured on the server.' }
  }

  if (typeof token !== 'string' || !token || token.length > 4096) {
    return { success: false, error: 'Please complete the CAPTCHA challenge.' }
  }

  const form = new FormData()
  form.append('secret', secret)
  form.append('response', token)
  const ip = request.headers.get('CF-Connecting-IP')
  if (ip) form.append('remoteip', ip)

  try {
    const res = await fetch(VERIFY_URL, { method: 'POST', body: form })
    if (!res.ok) {
      return { success: false, error: 'CAPTCHA verification is temporarily unavailable. Please try again.' }
    }
    const data = await res.json()
    if (!data?.success) {
      return { success: false, error: 'CAPTCHA verification failed. Please try again.' }
    }
    // Cloudflare returns the action configured by the widget. Reject a token
    // minted for a different form when the action is present.
    if (expectedAction && data.action && data.action !== expectedAction) {
      return { success: false, error: 'CAPTCHA verification failed. Please try again.' }
    }
    return { success: true }
  } catch {
    return { success: false, error: 'CAPTCHA verification is temporarily unavailable. Please try again.' }
  }
}
