import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { cpSync, createReadStream, existsSync, statSync } from 'node:fs'
import { join, normalize, resolve } from 'node:path'

/**
 * pdf.js support files (image decoders, standard fonts, CMaps, ICC profiles)
 * used by the board's PDF import. Served at /app/pdfjs/ in dev and copied into
 * the build, so they are same-origin and need no CSP changes.
 */
const PDFJS_DIRS = ['wasm', 'standard_fonts', 'cmaps', 'iccs']
const pdfjsRoot = resolve(__dirname, 'node_modules/pdfjs-dist')

function pdfjsAssets(): Plugin {
  let outDir = 'dist'
  return {
    name: 'empirica-pdfjs-assets',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir)
    },
    configureServer(server) {
      server.middlewares.use('/app/pdfjs/', (req, res, next) => {
        const rel = normalize(decodeURIComponent((req.url || '').split('?')[0])).replace(/^([/\\])+/, '')
        const top = rel.split(/[/\\]/)[0]
        const file = join(pdfjsRoot, rel)
        if (!PDFJS_DIRS.includes(top) || !file.startsWith(pdfjsRoot) || !existsSync(file) || !statSync(file).isFile())
          return next()
        if (file.endsWith('.wasm')) res.setHeader('content-type', 'application/wasm')
        else if (file.endsWith('.js')) res.setHeader('content-type', 'text/javascript')
        createReadStream(file).pipe(res)
      })
    },
    closeBundle() {
      for (const d of PDFJS_DIRS) cpSync(join(pdfjsRoot, d), join(outDir, 'pdfjs', d), { recursive: true })
    },
  }
}

// The SPA is served under /app (the static landing page lives at "/").
export default defineConfig({
  plugins: [react(), tailwindcss(), pdfjsAssets()],
  base: '/app/',
  server: {
    proxy: {
      // ws: board sessions use a WebSocket under /api/boards/:id/ws.
      '/api': { target: 'http://127.0.0.1:8787', ws: true },
    },
  },
})
