import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defaultBannerForCode, isDefaultBannerUrl } from './_default-banners.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('default banner lookup by subject code', () => {
  assert.deepEqual(defaultBannerForCode('9700'), {
    banner: '/img/banners/9700.webp',
    avatar: '/img/banners/avatar-biology.webp',
  })
  assert.equal(defaultBannerForCode('0620')?.avatar, '/img/banners/avatar-chemistry.webp')
  // case and whitespace do not matter
  assert.equal(defaultBannerForCode(' wac11 ')?.banner, '/img/banners/wac11.webp')
  assert.equal(defaultBannerForCode('0000'), null)
  assert.equal(defaultBannerForCode(''), null)
  assert.equal(defaultBannerForCode(null), null)
  assert.equal(defaultBannerForCode(9700), null)
})

test('only exact shipped banner paths are allowed', () => {
  assert.equal(isDefaultBannerUrl('/img/banners/9700.webp'), true)
  for (const bad of [
    '/img/banners/9700.webp?x=1',
    '/img/banners/../og-empirica-v2.png',
    '/img/banners/avatar-biology.webp',
    'https://evil.example/img/banners/9700.webp',
    ' /img/banners/9700.webp',
    '/img/banners/9999.webp',
    null,
    undefined,
    42,
  ]) {
    assert.equal(isDefaultBannerUrl(bad), false, String(bad))
  }
})

test('every syllabus seed has a default banner (including Edexcel modular qualifications and units)', () => {
  const seeds = fs.readFileSync(path.join(root, 'app/src/data/syllabusSeeds.ts'), 'utf8')
  const codes = [...seeds.matchAll(/"code": "([^"]+)"/g)].map((m) => m[1])
  assert.equal(codes.length, 140)
  for (const code of codes) assert.ok(defaultBannerForCode(code), `missing default banner for ${code}`)
  for (const code of [
    'WAC11', 'WAC14', 'WBS14', 'WEC14', 'WBI16', 'WCH16', 'WPH16', 'WMA14',
    '4XAC1', '4XBI1', '4XCH1', '4XCM1', '4XEC1', '4XEA1', '4XET1', '4XES2',
    '4XGE1', '4XHI1', '4XMAF', '4XMAH', '4XPH1', '4XRS1', '4XSD1',
  ]) {
    assert.equal(defaultBannerForCode(code)?.banner, `/img/banners/${code.toLowerCase()}.webp`)
  }
  assert.equal(defaultBannerForCode('4xch1')?.avatar, '/img/banners/avatar-chemistry.webp')
})

test('every catalogue code has its banner, thumbnail and avatar on disk', () => {
  const app = fs.readFileSync(path.join(root, 'app/src/data/defaultBanners.ts'), 'utf8')
  const codes = [...app.matchAll(/"code": "([^"]+)"/g)].map((m) => m[1])
  assert.ok(codes.length >= 90, `expected the full catalogue, got ${codes.length}`)
  for (const code of codes) {
    const d = defaultBannerForCode(code)
    assert.ok(d, code)
    for (const url of [d.banner, d.banner.replace('/banners/', '/banners/thumb/'), d.avatar]) {
      assert.ok(fs.existsSync(path.join(root, url)), `${code}: missing ${url}`)
    }
  }
})
