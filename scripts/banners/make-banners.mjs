// Renders the default course / profile banners (one per catalogue subject code)
// and the default subject avatars, in the exercise-book link-preview style.
//
//   PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core node scripts/banners/make-banners.mjs [code ...]
//
// Writes img/banners/<code>.webp (1500×500), img/banners/thumb/<code>.webp
// (480×160), img/banners/avatar-<family>.webp (512×512) and the manifests
// app/src/data/defaultBanners.ts + functions/api/_default-banners.js.
// Dev-only: needs a Chromium (playwright-core) and network for Google Fonts.
// Images are committed; this never runs in CI.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import sharp from 'sharp'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const outDir = path.join(root, 'img/banners')
const thumbDir = path.join(outDir, 'thumb')
fs.mkdirSync(thumbDir, { recursive: true })

// ---- catalogue -------------------------------------------------------------
const src = fs.readFileSync(path.join(root, 'app/src/data/syllabusSeeds.ts'), 'utf8')
const start = src.indexOf('= [', src.indexOf('SYLLABUS_SEEDS')) + 2
let depth = 0
let end = start
for (; end < src.length; end++) {
  if (src[end] === '[') depth++
  else if (src[end] === ']' && --depth === 0) break
}
const seeds = JSON.parse(src.slice(start, end + 1))

/** Banner file name for a code (codes are unique in the catalogue). */
const slug = (code) => code.toLowerCase().replace(/[^a-z0-9]+/g, '-')

const family = (s) => {
  const n = s.name.toLowerCase()
  if (n.startsWith('biology')) return 'biology'
  if (n.startsWith('chemistry')) return 'chemistry'
  if (n.startsWith('physics')) return 'physics'
  if (s.category === 'Sciences') return 'science'
  if (s.category === 'Math') return 'maths'
  if (s.category === 'Tech') return 'tech'
  if (s.category === 'Business') return 'business'
  if (s.category === 'Humanities') return 'humanities'
  if (s.category === 'Languages') return 'languages'
  if (s.category === 'Arts') return 'arts'
  return 'pe'
}

const LEVEL_LABEL = { IGCSE: 'IGCSE', GCSE: 'GCSE', IAL: s => (s.board === 'Cambridge' ? 'AS & A Level' : 'International A Level'), 'A-level': 'A Level', 'O Level': 'O Level' }
const levelLabel = (s) => {
  const v = LEVEL_LABEL[s.levelTag]
  return typeof v === 'function' ? v(s) : v ?? s.levelTag
}

// ---- line art (viewBox 0 0 360 330) ---------------------------------------
const INK = '#2a1d16'
const ACC = '#b8673d'
const SOFT = '#ecd9c4'
const st = (c = INK, w = 4) => `fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`

const ART = {
  biology: (() => {
    // DNA helix
    let a = '', b = '', rungs = ''
    for (let i = 0; i <= 60; i++) {
      const y = 20 + i * 4.8
      const x1 = 120 + 55 * Math.sin(i / 60 * Math.PI * 3)
      const x2 = 120 - 55 * Math.sin(i / 60 * Math.PI * 3)
      a += `${i ? 'L' : 'M'}${x1.toFixed(1)} ${y.toFixed(1)}`
      b += `${i ? 'L' : 'M'}${x2.toFixed(1)} ${y.toFixed(1)}`
      if (i % 5 === 2) rungs += `<line x1="${x1.toFixed(1)}" y1="${y}" x2="${x2.toFixed(1)}" y2="${y}" ${st(ACC, 3)}/>`
    }
    return `${rungs}<path d="${a}" ${st()}/><path d="${b}" ${st()}/>
      <path d="M250 250 C250 170 300 130 345 120 C350 190 320 245 250 250Z" fill="${SOFT}" ${st()}/>
      <path d="M250 250 C275 210 300 180 335 135" ${st(ACC, 3)}/>`
  })(),
  chemistry: `
    <path d="M130 30 h60 M142 30 v80 L85 260 a18 18 0 0 0 17 26 h116 a18 18 0 0 0 17 -26 L178 110 v-80" ${st()}/>
    <path d="M110 200 Q135 190 160 200 T210 200 L232 262 a12 12 0 0 1 -11 16 h-122 a12 12 0 0 1 -11 -16Z" fill="${SOFT}" stroke="none"/>
    <circle cx="140" cy="235" r="7" ${st(ACC, 3)}/><circle cx="175" cy="215" r="5" ${st(ACC, 3)}/><circle cx="195" cy="250" r="9" ${st(ACC, 3)}/>
    <polygon points="300,60 334,80 334,120 300,140 266,120 266,80" ${st()}/>
    <polygon points="300,74 322,87 322,113 300,126 278,113 278,87" ${st(ACC, 3)}/>
    <line x1="300" y1="140" x2="300" y2="180" ${st()}/><circle cx="300" cy="188" r="8" ${st()}/>`,
  physics: `
    <ellipse cx="160" cy="150" rx="120" ry="44" ${st()}/>
    <ellipse cx="160" cy="150" rx="120" ry="44" transform="rotate(60 160 150)" ${st()}/>
    <ellipse cx="160" cy="150" rx="120" ry="44" transform="rotate(-60 160 150)" ${st()}/>
    <circle cx="160" cy="150" r="16" fill="${ACC}"/>
    <circle cx="280" cy="150" r="7" fill="${INK}"/>
    <path d="M40 290 q20 -30 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0" ${st(ACC, 4)}/>`,
  science: `
    <path d="M60 250 C60 150 130 90 220 80 C230 180 170 250 60 250Z" fill="${SOFT}" ${st()}/>
    <path d="M60 250 C110 190 150 150 205 100" ${st(ACC, 3)}/>
    <path d="M240 120 h50 M250 120 v60 l-35 80 a12 12 0 0 0 11 17 h78 a12 12 0 0 0 11 -17 l-35 -80 v-60" ${st()}/>
    <path d="M20 300 q25 -22 50 0 t50 0 t50 0 t50 0 t50 0 t50 0" ${st(ACC, 4)}/>`,
  maths: `
    <line x1="40" y1="280" x2="330" y2="280" ${st()}/><line x1="70" y1="300" x2="70" y2="20" ${st()}/>
    <path d="M325 280 l-14 -8 M325 280 l-14 8 M70 25 l-8 14 M70 25 l8 14" ${st()}/>
    <path d="M90 60 Q190 420 300 60" ${st(ACC, 5)}/>
    <circle cx="195" cy="240" r="7" fill="${INK}"/>
    <text x="255" y="210" font-family="Fraunces, serif" font-style="italic" font-weight="600" font-size="64" fill="${INK}">π</text>
    <text x="215" y="95" font-family="Caveat, cursive" font-weight="700" font-size="48" fill="${ACC}">y=x²</text>`,
  tech: `
    <rect x="50" y="40" width="270" height="180" rx="14" fill="${SOFT}" ${st()}/>
    <rect x="70" y="60" width="230" height="140" rx="6" fill="#f6efe4" ${st(INK, 3)}/>
    <path d="M150 105 l-30 25 l30 25 M220 105 l30 25 l-30 25 M200 95 l-30 70" ${st(ACC, 5)}/>
    <path d="M150 220 l-15 50 h100 l-15 -50 M110 280 h150" ${st()}/>`,
  business: `
    <line x1="40" y1="290" x2="330" y2="290" ${st()}/>
    <rect x="70" y="210" width="44" height="80" fill="${SOFT}" ${st()}/>
    <rect x="140" y="160" width="44" height="130" fill="${SOFT}" ${st()}/>
    <rect x="210" y="110" width="44" height="180" fill="${SOFT}" ${st()}/>
    <path d="M60 180 L130 120 L190 140 L300 40" ${st(ACC, 5)}/><path d="M300 40 l-26 4 M300 40 l-4 26" ${st(ACC, 5)}/>
    <circle cx="305" cy="225" r="34" ${st()}/><text x="284" y="242" font-family="Fraunces, serif" font-weight="700" font-size="48" fill="${ACC}">%</text>`,
  humanities: `
    <circle cx="140" cy="150" r="110" fill="${SOFT}" ${st()}/>
    <ellipse cx="140" cy="150" rx="50" ry="110" ${st(INK, 3)}/>
    <line x1="140" y1="40" x2="140" y2="260" ${st(INK, 3)}/>
    <path d="M38 110 h204 M38 190 h204" ${st(INK, 3)}/>
    <path d="M90 95 q25 -18 40 5 t35 10 q10 25 -15 35 t-30 25 q-20 -5 -25 -30 t-5 -45" fill="#f6efe4" ${st(ACC, 3)}/>
    <path d="M250 300 v-110 h90 v110 M245 190 l50 -30 l50 30 M268 205 v80 M295 205 v80 M322 205 v80 M240 300 h110" ${st()}/>`,
  languages: `
    <path d="M40 60 h190 a20 20 0 0 1 20 20 v90 a20 20 0 0 1 -20 20 h-120 l-40 34 v-34 h-30 a20 20 0 0 1 -20 -20 v-90 a20 20 0 0 1 20 -20Z" fill="${SOFT}" ${st()}/>
    <text x="80" y="160" font-family="Fraunces, serif" font-weight="700" font-size="86" fill="${INK}">Aa</text>
    <path d="M330 150 h-120 a16 16 0 0 0 -16 16 v70 a16 16 0 0 0 16 16 h90 l32 28 v-28 a16 16 0 0 0 14 -16 v-70 a16 16 0 0 0 -16 -16Z" fill="#f6efe4" ${st(ACC, 4)}/>
    <text x="222" y="228" font-family="Caveat, cursive" font-weight="700" font-size="60" fill="${ACC}">“…”</text>`,
  arts: `
    <path d="M150 40 C60 40 20 120 40 190 C60 260 150 290 200 260 C230 240 200 210 220 195 C250 175 300 200 300 140 C300 80 230 40 150 40Z" fill="${SOFT}" ${st()}/>
    <circle cx="110" cy="110" r="18" fill="${ACC}"/><circle cx="170" cy="85" r="16" fill="${INK}"/><circle cx="230" cy="115" r="15" fill="#d9a066"/><circle cx="85" cy="180" r="16" fill="#8a4b2b"/>
    <ellipse cx="150" cy="210" rx="20" ry="16" fill="#f6efe4" ${st(INK, 3)}/>
    <path d="M300 300 v-120 l50 -14 v110" ${st()}/><ellipse cx="288" cy="300" rx="16" ry="12" fill="${INK}"/><ellipse cx="338" cy="278" rx="16" ry="12" fill="${INK}"/>`,
  pe: `
    <circle cx="150" cy="170" r="110" fill="${SOFT}" ${st()}/>
    <circle cx="150" cy="170" r="88" fill="#f6efe4" ${st(INK, 3)}/>
    <path d="M130 45 h40 M150 45 v15 M240 75 l18 -18" ${st()}/>
    <path d="M150 170 v-60 M150 170 l45 30" ${st(ACC, 6)}/><circle cx="150" cy="170" r="8" fill="${INK}"/>
    <path d="M250 300 q40 -50 100 -40 M230 320 q50 -60 130 -45" ${st(ACC, 4)}/>`,
}

// ---- render ----------------------------------------------------------------
const pwPath = process.env.PLAYWRIGHT_CORE
if (!pwPath) throw new Error('Set PLAYWRIGHT_CORE to a playwright-core folder.')
const { chromium } = await import(pathToFileURL(path.join(pwPath, 'index.mjs')).href)
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1500, height: 500 } })
await page.goto(pathToFileURL(path.join(root, 'scripts/banners/template.html')).href)
await page.evaluate(() => document.fonts.ready)

const only = process.argv.slice(2)
const todo = only.length ? seeds.filter((s) => only.includes(s.code)) : seeds

for (const s of todo) {
  // "Mathematics – Additional" reads better as "Additional Mathematics" on a banner.
  const name = s.name.replace(/^(.+?) – (.+)$/, (_, a, b) => (b === 'Additional' ? `${b} ${a}` : `${a} ${b}`))
  await page.setViewportSize({ width: 1500, height: 500 })
  await page.evaluate(
    ({ name, code, meta, art }) => {
      document.body.className = ''
      const t = document.getElementById('title')
      t.textContent = name
      let size = 118
      t.style.fontSize = size + 'px'
      // one line when possible, two at most; shrink until it fits the band
      while ((t.scrollWidth > 820 || t.offsetHeight > (size > 92 ? size * 1.05 : size * 2.05)) && size > 54) {
        size -= 2
        t.style.fontSize = size + 'px'
      }
      const lines = Math.round(t.offsetHeight / (size * 0.98))
      t.style.top = (lines > 1 ? 128 : 162) + 'px'
      const c = document.getElementById('code')
      c.style.top = (lines > 1 ? 128 + t.offsetHeight + 10 : 300) + 'px'
      c.innerHTML = `${code}<svg width="0" height="0"></svg>`
      const w = c.getBoundingClientRect().width
      c.querySelector('svg').outerHTML = `<svg width="${w + 20}" height="16" viewBox="0 0 ${w + 20} 16"><path d="M4 10 C ${w * 0.3} 4, ${w * 0.7} 14, ${w + 14} 6" fill="none" stroke="#b8673d" stroke-width="5" stroke-linecap="round"/></svg>`
      document.getElementById('meta').innerHTML = meta
      document.getElementById('art').innerHTML = `<svg viewBox="0 0 360 330">${art}</svg>`
    },
    { name, code: s.code, meta: `<b>${s.board}</b> · ${levelLabel(s)}`, art: ART[family(s)] },
  )
  const png = await page.screenshot({ type: 'png' })
  const file = slug(s.code)
  await sharp(png).webp({ quality: 82 }).toFile(path.join(outDir, `${file}.webp`))
  await sharp(png).resize(480, 160).webp({ quality: 80 }).toFile(path.join(thumbDir, `${file}.webp`))
  process.stdout.write(`${s.code} `)
}

if (!only.length) {
  await page.setViewportSize({ width: 512, height: 512 })
  for (const fam of Object.keys(ART)) {
    await page.evaluate((art) => {
      document.body.className = 'avatar'
      document.getElementById('art2').innerHTML = `<svg viewBox="0 0 360 330">${art}</svg>`
    }, ART[fam])
    const png = await page.screenshot({ type: 'png' })
    await sharp(png).resize(256, 256).webp({ quality: 85 }).toFile(path.join(outDir, `avatar-${fam}.webp`))
  }
}

  // ---- manifests -----------------------------------------------------------
  const rows = seeds
    .map((s) => ({ code: s.code, name: s.name, board: s.board, level: s.levelTag, family: family(s), file: slug(s.code) }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code))
  const header = '// Generated by scripts/banners/make-banners.mjs — do not edit by hand.\n'
  fs.writeFileSync(
    path.join(root, 'app/src/data/defaultBanners.ts'),
    `${header}export interface DefaultBanner {\n  code: string\n  name: string\n  board: string\n  level: string\n  family: string\n  url: string\n  thumbUrl: string\n}\n\n` +
      `export const DEFAULT_BANNERS: DefaultBanner[] = ${JSON.stringify(
        rows.map((r) => ({ code: r.code, name: r.name, board: r.board, level: r.level, family: r.family, url: `/img/banners/${r.file}.webp`, thumbUrl: `/img/banners/thumb/${r.file}.webp` })),
        null,
        2,
      )}\n\n` +
      `const BY_CODE = new Map(DEFAULT_BANNERS.map((b) => [b.code.toUpperCase(), b]))\n\n` +
      `/** The default banner for a subject code, if the catalogue has one. */\nexport const defaultBannerFor = (code: string | null | undefined): DefaultBanner | null =>\n  code ? (BY_CODE.get(code.trim().toUpperCase()) ?? null) : null\n\n` +
      `/** True for one of our own default banner images (not an upload). */\nexport const isDefaultBannerUrl = (url: string | null | undefined): boolean =>\n  !!url && DEFAULT_BANNERS.some((b) => b.url === url)\n`,
  )
  fs.writeFileSync(
    path.join(root, 'functions/api/_default-banners.js'),
    `${header}// Server-side allow-list for the default course / profile banners in img/banners/.\n\n` +
      `/** subject code (upper case) -> { banner, avatar } */\n/** @type {Map<string, { banner: string, avatar: string }>} */\nconst BY_CODE = new Map(${JSON.stringify(
        rows.map((r) => [r.code.toUpperCase(), { banner: `/img/banners/${r.file}.webp`, avatar: `/img/banners/avatar-${r.family}.webp` }]),
      )})\n\n` +
      `const BANNERS = new Set([...BY_CODE.values()].map((v) => v.banner))\n\n` +
      `/** Our own default banner and subject avatar for a course subject code, or null. */\nexport function defaultBannerForCode(code) {\n  if (typeof code !== 'string') return null\n  return BY_CODE.get(code.trim().toUpperCase()) ?? null\n}\n\n` +
      `/** True only for one of the shipped default banner paths (exact match). */\nexport function isDefaultBannerUrl(url) {\n  return typeof url === 'string' && BANNERS.has(url)\n}\n`,
  )
await browser.close()
console.log('\ndone')
