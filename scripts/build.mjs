/**
 * Assembles the Cloudflare Pages deploy output (dist/):
 *   dist/            → the static landing page (repo root files)
 *   dist/app/        → the React SPA (post-login website)
 *   dist/_redirects  → SPA fallback for /app/*
 */
import { cpSync, mkdirSync, rmSync, existsSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url)) + '/..'
const dist = join(root, 'dist')

rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })

// 1. Landing page (static) + security headers
for (const item of [
  'index.html',
  '404.html',
  'css',
  'js',
  'img',
  'terms',
  'privacy',
  'robots.txt',
  'sitemap.xml',
  '.well-known',
]) {
  cpSync(join(root, item), join(dist, item), { recursive: true })
}
writeFileSync(
  join(dist, '_headers'),
  `/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: SAMEORIGIN
  X-Permitted-Cross-Domain-Policies: none
  Referrer-Policy: strict-origin-when-cross-origin
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Permissions-Policy: camera=(self "https://meet.google.com" "https://zoom.us" "https://*.zoom.us"), microphone=(self "https://meet.google.com" "https://zoom.us" "https://*.zoom.us"), display-capture=(self "https://meet.google.com" "https://zoom.us" "https://*.zoom.us"), autoplay=(self "https://meet.google.com" "https://zoom.us" "https://*.zoom.us"), fullscreen=(self "https://meet.google.com" "https://zoom.us" "https://*.zoom.us"), geolocation=(), payment=(), usb=(), serial=(), bluetooth=()
  Content-Security-Policy: default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' blob: https:; connect-src 'self' data: https://challenges.cloudflare.com https://*.livekit.cloud wss://*.livekit.cloud; frame-src https://challenges.cloudflare.com https://www.youtube-nocookie.com https://meet.google.com https://zoom.us https://*.zoom.us https://*.zoom.com; object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'; upgrade-insecure-requests
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Resource-Policy: same-origin

# Long-lived immutable assets (hashed filenames / static artwork).
/img/*
  Cache-Control: public, max-age=31536000, immutable

# OpenGraph share preview banners must remain fetchable cross-origin by WhatsApp / messaging previews.
/img/share-*.png
  ! Cross-Origin-Resource-Policy
  Cross-Origin-Resource-Policy: cross-origin
  ! Cache-Control
  Cache-Control: public, max-age=86400
/app/assets/*
  Cache-Control: public, max-age=31536000, immutable

# Landing CSS/JS filenames are not hashed, so revalidate on every page load.
# A long cache served stale layouts/scripts after a deploy. The hashed app
# bundle under /app/assets/* is still cached immutably above.
/css/*
  Cache-Control: public, max-age=0, must-revalidate
/js/*
  Cache-Control: public, max-age=0, must-revalidate

# HTML entry points must revalidate so deploys are picked up immediately.
/
  Cache-Control: public, max-age=0, must-revalidate
/app/
  Cache-Control: public, max-age=0, must-revalidate

# The signed-in app and API have no business in search results.
/app/*
  X-Robots-Tag: noindex, nofollow
/api/*
  X-Robots-Tag: noindex
`,
)

writeFileSync(
  join(dist, '_redirects'),
  `/login           /app/login           302
/signup          /app/signup          302
/register        /app/signup          302
/feedback        /app/feedback        302
/profile         /app/profile         302
/reset-password  /app/reset-password  302
/courses         /app/courses         302
/dashboard       /app/dashboard       302
/manage-courses  /app/manage-courses  302
/live-sessions   /app/live-sessions   302
/homework        /app/homework        302
/history         /app/history         302
/therapy         /app/therapy         302
/users           /app/users           302
/requests        /app/requests        302
/teacher         /app/teacher         302
`,
)

// 2. React SPA build output → dist/app
const appDist = join(root, 'app', 'dist')
if (!existsSync(appDist)) {
  console.error('app/dist missing — run `npm run build --prefix app` first.')
  process.exit(1)
}
cpSync(appDist, join(dist, 'app'), { recursive: true })

console.log('dist/ ready: landing at /, SPA at /app')
