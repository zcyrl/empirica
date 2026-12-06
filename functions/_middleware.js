/**
 * Canonical-host redirect.
 *
 * Anyone who reaches the project through *.pages.dev (including preview
 * deployments) is sent to the custom domain with the same path/query, so the
 * zone WAF/rate-limit rules cannot be bypassed via the pages.dev hostname.
 *
 * Local development is never redirected.
 *
 * After that, HTML page loads go through the Turnstile human gate
 * (functions/api/_human-gate.js) until the visitor holds a valid cookie.
 */

import { VERIFY_PATH, gatePage, handleVerify, hasHumanCookie, shouldGate } from './api/_human-gate.js'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

/** JSON response for malformed API paths that bypass the API catch-all. */
function apiNotFound() {
  return new Response(JSON.stringify({ error: 'Not found' }), {
    status: 404,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'SAMEORIGIN',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'cross-origin-resource-policy': 'same-origin',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    },
  })
}

/** Shows the Turnstile check before any page until the visitor has passed it. */
async function humanGate(context) {
  const { request, env } = context
  const url = new URL(request.url)
  if (url.pathname === VERIFY_PATH) return handleVerify(request, env || {})
  if (shouldGate(request, env || {}) && !(await hasHumanCookie(request, env || {}))) {
    return gatePage(request, env || {})
  }
  return context.next()
}

export async function onRequest(context) {
  const url = new URL(context.request.url)

  // A doubled slash does not match functions/api/[[route]].ts, so without this
  // guard `/api/admin//users` would be served the static SPA fallback (200 HTML)
  // instead of an API 404.
  if (url.pathname.startsWith('/api/') && /\/{2,}/.test(url.pathname)) return apiNotFound()

  const host = url.hostname.toLowerCase()

  const isPagesDev = host === 'pages.dev' || host.endsWith('.pages.dev')
  const isLocal = LOCAL_HOSTS.has(host) || host.endsWith('.localhost')

  if (!isPagesDev || isLocal) return humanGate(context)

  const canonicalHost = ((context.env && context.env.CANONICAL_HOST) || '')
    .trim()
    .toLowerCase()
  // No canonical custom domain configured yet (production is *.pages.dev), so
  // never redirect to the placeholder value or back to another pages.dev host.
  if (
    !canonicalHost ||
    canonicalHost === 'domain_here' ||
    canonicalHost === host ||
    canonicalHost.endsWith('.pages.dev')
  ) {
    return humanGate(context)
  }
  const target = new URL(context.request.url)
  target.protocol = 'https:'
  target.host = canonicalHost

  // 308 keeps the method and body, so mutating API calls are not downgraded
  // to GET by the redirect (301 is treated as GET by many clients).
  return Response.redirect(target.toString(), 308)
}
