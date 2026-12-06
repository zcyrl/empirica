/**
 * Human gate — a full-page Cloudflare Turnstile check shown before any page.
 *
 * Runs from functions/_middleware.js on HTML page navigations only. API calls,
 * static assets, share previews and well-known files are never gated, so the
 * SPA, WebSockets and email links keep working.
 *
 * Flow
 *  1. A browser without a valid `empr_human` cookie asks for a page.
 *  2. It gets a small interstitial page with the Turnstile widget instead.
 *  3. Turnstile passes → the page POSTs the token to /__verify.
 *  4. The token is checked server-side; on success an HMAC-signed cookie is set
 *     (valid HUMAN_TTL) and the browser is redirected to the page it wanted.
 *
 * Config
 *  - TURNSTILE_SECRET   (already required in production for signup)
 *  - TURNSTILE_SITE_KEY (optional, defaults to the public key used by the SPA)
 *  - HUMAN_GATE = "0"   turns the gate off without a deploy of code
 *
 * Local development uses Cloudflare's always-pass test keys, so the gate can
 * be seen and tested with `wrangler pages dev` without any secret.
 */

import { verifyTurnstile } from './_turnstile.js'

export const VERIFY_PATH = '/__verify'
const COOKIE = 'empr_human'
const HUMAN_TTL = 60 * 60 * 24 // 24 hours
const DEFAULT_SITE_KEY = '0x4AAAAAAFubs6VVIjlkqOn7'
/* https://developers.cloudflare.com/turnstile/troubleshooting/testing/ */
const TEST_SITE_KEY = '1x00000000000000000000AA'
const TEST_SECRET = '1x0000000000000000000000000000000AA'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

/** Link-preview and search crawlers may read public pages (not /app). */
const CRAWLER_UA =
  /(googlebot|bingbot|duckduckbot|yandexbot|applebot|facebookexternalhit|facebot|twitterbot|whatsapp|telegrambot|slackbot|discordbot|linkedinbot|pinterestbot|skypeuripreview)/i

const encoder = new TextEncoder()

function isLocal(url) {
  const host = url.hostname.toLowerCase()
  return LOCAL_HOSTS.has(host) || host.endsWith('.localhost')
}

function keys(env, url) {
  if (isLocal(url) && !(env.TURNSTILE_SECRET || '').trim()) {
    return { siteKey: TEST_SITE_KEY, secret: TEST_SECRET }
  }
  return {
    siteKey: (env.TURNSTILE_SITE_KEY || '').trim() || DEFAULT_SITE_KEY,
    secret: (env.TURNSTILE_SECRET || '').trim(),
  }
}

function hasFileExtension(pathname) {
  const last = pathname.split('/').pop() || ''
  const dot = last.lastIndexOf('.')
  return dot > 0 && last.slice(dot + 1).toLowerCase() !== 'html'
}

/** Only top-level HTML page loads are gated. */
export function shouldGate(request, env) {
  if ((env.HUMAN_GATE || '').trim() === '0') return false
  // Without a secret nothing could ever pass, so fail open rather than take the
  // whole site down (signup/feedback still fail closed in _turnstile.js).
  if (!keys(env, new URL(request.url)).secret) {
    console.warn('human gate skipped: TURNSTILE_SECRET is not configured')
    return false
  }
  const method = request.method
  if (method !== 'GET' && method !== 'HEAD') return false

  const url = new URL(request.url)
  const path = url.pathname
  if (
    path.startsWith('/api/') ||
    path === '/api' ||
    path.startsWith('/share/') ||
    path.startsWith('/.well-known/') ||
    path === '/robots.txt' ||
    path === '/sitemap.xml' ||
    hasFileExtension(path)
  ) {
    return false
  }

  // Sub-resource or fetch requests are not page views.
  const dest = request.headers.get('sec-fetch-dest')
  if (dest && dest !== 'document') return false
  const accept = request.headers.get('accept') || ''
  if (!dest && !accept.includes('text/html')) return false

  // Let previews/search engines read the public landing pages. The signed-in
  // app is noindex anyway and always requires the check.
  const isApp = path === '/app' || path.startsWith('/app/')
  if (!isApp && CRAWLER_UA.test(request.headers.get('user-agent') || '')) return false

  return true
}

/* ── signed cookie ─────────────────────────────────────────────────── */

async function hmacKey(secret) {
  const material = await crypto.subtle.digest('SHA-256', encoder.encode(`empirica-human-gate:${secret}`))
  return crypto.subtle.importKey('raw', material, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ])
}

function toHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function fromHex(hex) {
  if (!/^[0-9a-f]+$/.test(hex) || hex.length % 2) return null
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

function readCookie(request, name) {
  const header = request.headers.get('cookie') || ''
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === name) return v.join('=')
  }
  return null
}

export async function hasHumanCookie(request, env) {
  const value = readCookie(request, COOKIE)
  if (!value) return false
  const [exp, sig] = value.split('.')
  const expiry = Number(exp)
  if (!Number.isFinite(expiry) || expiry < Math.floor(Date.now() / 1000) || !sig) return false
  const sigBytes = fromHex(sig)
  if (!sigBytes) return false
  const { secret } = keys(env, new URL(request.url))
  if (!secret) return false
  // crypto.subtle.verify compares in constant time.
  return crypto.subtle.verify('HMAC', await hmacKey(secret), sigBytes, encoder.encode(`v1:${exp}`))
}

async function humanCookie(env, url) {
  const { secret } = keys(env, url)
  const exp = String(Math.floor(Date.now() / 1000) + HUMAN_TTL)
  const sig = toHex(await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(`v1:${exp}`)))
  const secure = isLocal(url) ? '' : '; Secure'
  return `${COOKIE}=${exp}.${sig}; Path=/; Max-Age=${HUMAN_TTL}; HttpOnly; SameSite=Lax${secure}`
}

/* ── page + verify endpoint ────────────────────────────────────────── */

/** Only same-site relative paths, never `//evil.com` or `/\evil.com`. */
function safeNext(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return '/'
  }
  if (value.startsWith(VERIFY_PATH)) return '/'
  return value.slice(0, 2048)
}

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

export function gatePage(request, env, { next, error, status = 200 } = {}) {
  const url = new URL(request.url)
  const { siteKey } = keys(env, url)
  const target = safeNext(next ?? url.pathname + url.search)
  const nonce = toHex(crypto.getRandomValues(new Uint8Array(16)))

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Just a moment… · Empirica</title>
<link rel="icon" href="/img/logo.svg">
<style>
  :root { --bg:#f4ede4; --surface:#fbf7f1; --ink:#3b2a20; --muted:#8a7565; --line:#e3d6c6; --accent:#8b5e3c; --error:#a33a2a; }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#15110e; --surface:#1e1814; --ink:#f3e9dd; --muted:#a8957f; --line:#34291f; --accent:#d4a27a; --error:#e08a7a; }
  }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; }
  body { display:grid; place-items:center; padding:16px; background:var(--bg); color:var(--ink);
         font: 16px/1.5 Inter, system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { width:100%; max-width:420px; text-align:center; background:var(--surface);
         border:1px solid var(--line); border-radius:18px; padding:36px 24px 28px; }
  img { width:56px; height:56px; }
  h1 { font: 600 1.45rem/1.25 Fraunces, Georgia, serif; margin:16px 0 6px; }
  p { margin:0 0 22px; color:var(--muted); }
  .cf-turnstile { display:flex; justify-content:center; min-height:65px; }
  .error { color:var(--error); margin:14px 0 0; font-size:.92rem; }
  noscript p { margin-top:16px; color:var(--error); }
  footer { margin-top:22px; font-size:.78rem; color:var(--muted); }
</style>
</head>
<body>
<main>
  <img src="/img/logo.svg" alt="">
  <h1>Checking you're human</h1>
  <p>This keeps Empirica safe for teachers and students. It only takes a moment.</p>
  <form id="gate" method="post" action="${VERIFY_PATH}">
    <input type="hidden" name="next" value="${esc(target)}">
    <div class="cf-turnstile" data-sitekey="${esc(siteKey)}" data-action="gate" data-theme="auto" data-callback="empiricaHuman"></div>
  </form>
  ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
  <noscript><p>Please enable JavaScript to continue.</p></noscript>
  <footer>Protected by Cloudflare Turnstile</footer>
</main>
<script nonce="${nonce}">
  window.empiricaHuman = function () { document.getElementById('gate').submit() }
</script>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
</body>
</html>`

  return new Response(request.method === 'HEAD' ? null : html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'content-security-policy': [
        "default-src 'none'",
        `script-src 'nonce-${nonce}' https://challenges.cloudflare.com`,
        "frame-src https://challenges.cloudflare.com",
        "connect-src https://challenges.cloudflare.com",
        "style-src 'unsafe-inline'",
        "img-src 'self'",
        "form-action 'self'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
      ].join('; '),
    },
  })
}

function sameOrigin(request) {
  const origin = request.headers.get('origin')
  if (!origin) return true // some browsers omit Origin on same-origin form posts
  try {
    return new URL(origin).host === new URL(request.url).host
  } catch {
    return false
  }
}

/** POST /__verify — checks the Turnstile token and sets the cookie. */
export async function handleVerify(request, env) {
  if (request.method !== 'POST') return Response.redirect(new URL('/', request.url).toString(), 303)
  if (!sameOrigin(request)) return new Response('Forbidden', { status: 403 })

  const url = new URL(request.url)
  let form
  try {
    form = await request.formData()
  } catch {
    return gatePage(request, env, { next: '/', error: 'Something went wrong. Please try again.', status: 400 })
  }
  const next = safeNext(form.get('next'))
  const { secret } = keys(env, url)
  // Test keys do not echo the widget action, so only check it for real keys.
  const action = secret === TEST_SECRET ? undefined : 'gate'
  const result = await verifyTurnstile(request, { TURNSTILE_SECRET: secret }, form.get('cf-turnstile-response'), action)

  if (!result.success) {
    return gatePage(request, env, { next, error: result.error || 'Verification failed. Please try again.', status: 403 })
  }

  return new Response(null, {
    status: 303,
    headers: {
      location: next,
      'set-cookie': await humanCookie(env, url),
      'cache-control': 'no-store',
    },
  })
}
