/**
 * Assembles the Cloudflare Pages deploy output (dist/):
 *   dist/            → the static landing page (repo root files)
 *   dist/app/        → the React SPA (post-login website)
 *   dist/_redirects  → SPA fallback for /app/*
 */
import { cpSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url)) + '/..'
const dist = join(root, 'dist')

rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })

// 1. Landing page (static)
for (const item of ['index.html', 'css', 'js', 'img']) {
  cpSync(join(root, item), join(dist, item), { recursive: true })
}

// 2. React SPA build output → dist/app
const appDist = join(root, 'app', 'dist')
if (!existsSync(appDist)) {
  console.error('app/dist missing — run `npm run build --prefix app` first.')
  process.exit(1)
}
cpSync(appDist, join(dist, 'app'), { recursive: true })

console.log('dist/ ready: landing at /, SPA at /app')
