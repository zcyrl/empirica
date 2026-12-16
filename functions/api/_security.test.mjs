import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEVICE_COOKIE,
  DEVICE_TTL_SECONDS,
  LAST_SEEN_WRITE_MS,
  LOGIN_HISTORY_KEEP,
  describeUserAgent,
  findSessionConflict,
  formatSignInPlace,
  normalizeWhatsapp,
  publicSessionKey,
  shouldAlertNewSignIn,
  shouldTouchLastActive,
} from './_security.js'

test('constants', () => {
  assert.equal(DEVICE_COOKIE, 'empr_device')
  assert.equal(DEVICE_TTL_SECONDS, 400 * 24 * 60 * 60)
  assert.equal(LAST_SEEN_WRITE_MS, 5 * 60 * 1000)
  assert.equal(LOGIN_HISTORY_KEEP, 20)
})

test('WhatsApp: empty input clears the number', () => {
  assert.deepEqual(normalizeWhatsapp(''), { ok: true, value: null })
  assert.deepEqual(normalizeWhatsapp('   '), { ok: true, value: null })
  assert.deepEqual(normalizeWhatsapp(null), { ok: true, value: null })
  assert.deepEqual(normalizeWhatsapp(undefined), { ok: true, value: null })
})

test('WhatsApp: international formats normalise to E.164', () => {
  assert.deepEqual(normalizeWhatsapp('+20 100 123 4567'), { ok: true, value: '+201001234567' })
  assert.deepEqual(normalizeWhatsapp('0020-100-123-4567'), { ok: true, value: '+201001234567' })
  assert.deepEqual(normalizeWhatsapp('+44 (7700) 900.123'), { ok: true, value: '+447700900123' })
  assert.deepEqual(normalizeWhatsapp('+971501234567'), { ok: true, value: '+971501234567' })
})

test('WhatsApp: Egyptian local mobile numbers get +20', () => {
  assert.deepEqual(normalizeWhatsapp('01001234567'), { ok: true, value: '+201001234567' })
  assert.deepEqual(normalizeWhatsapp('0111 234 5678'), { ok: true, value: '+201112345678' })
  assert.deepEqual(normalizeWhatsapp('012-1234-5678'), { ok: true, value: '+201212345678' })
  assert.deepEqual(normalizeWhatsapp('01512345678'), { ok: true, value: '+201512345678' })
})

test('WhatsApp: rejects junk, missing country code, bad Egyptian numbers', () => {
  for (const bad of [
    'abc',
    '12345',
    '1001234567', // no country code, not local Egyptian format
    '+0123456789',
    '+1234567', // too short (7 digits)
    '+1234567890123456', // too long (16 digits)
    '01312345678', // 013 is not an Egyptian mobile prefix
    '+20 2 1234 5678', // Egyptian landline
    '+2010012345', // Egyptian mobile too short
    '+20 100 123 4567 x',
    42,
    {},
  ]) {
    const r = normalizeWhatsapp(bad)
    assert.equal(r.ok, false, `should reject ${JSON.stringify(bad)}`)
    assert.equal(typeof r.error, 'string')
    assert.ok(r.error.length > 0)
  }
})

const UA = {
  chromeWin:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  edgeWin:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  safariMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  safariIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  chromeIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  safariIpad:
    'Mozilla/5.0 (iPad; CPU OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1',
  chromeAndroidPhone:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  samsungAndroidTablet:
    'Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Safari/537.36',
  firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  operaWin:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0',
  chromeOs:
    'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  firefoxIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15',
}

test('describeUserAgent: common browsers, systems and device types', () => {
  assert.deepEqual(describeUserAgent(UA.chromeWin), {
    browser: 'Chrome',
    os: 'Windows',
    deviceType: 'desktop',
    label: 'Chrome on Windows',
  })
  assert.deepEqual(describeUserAgent(UA.edgeWin), {
    browser: 'Edge',
    os: 'Windows',
    deviceType: 'desktop',
    label: 'Edge on Windows',
  })
  assert.deepEqual(describeUserAgent(UA.safariMac), {
    browser: 'Safari',
    os: 'macOS',
    deviceType: 'desktop',
    label: 'Safari on macOS',
  })
  assert.deepEqual(describeUserAgent(UA.safariIphone), {
    browser: 'Safari',
    os: 'iOS',
    deviceType: 'mobile',
    label: 'Safari on iOS',
  })
  assert.deepEqual(describeUserAgent(UA.chromeIphone), {
    browser: 'Chrome',
    os: 'iOS',
    deviceType: 'mobile',
    label: 'Chrome on iOS',
  })
  assert.deepEqual(describeUserAgent(UA.firefoxIphone), {
    browser: 'Firefox',
    os: 'iOS',
    deviceType: 'mobile',
    label: 'Firefox on iOS',
  })
  assert.deepEqual(describeUserAgent(UA.safariIpad), {
    browser: 'Safari',
    os: 'iPadOS',
    deviceType: 'tablet',
    label: 'Safari on iPadOS',
  })
  assert.deepEqual(describeUserAgent(UA.chromeAndroidPhone), {
    browser: 'Chrome',
    os: 'Android',
    deviceType: 'mobile',
    label: 'Chrome on Android',
  })
  assert.deepEqual(describeUserAgent(UA.samsungAndroidTablet), {
    browser: 'Samsung Internet',
    os: 'Android',
    deviceType: 'tablet',
    label: 'Samsung Internet on Android',
  })
  assert.deepEqual(describeUserAgent(UA.firefoxLinux), {
    browser: 'Firefox',
    os: 'Linux',
    deviceType: 'desktop',
    label: 'Firefox on Linux',
  })
  assert.deepEqual(describeUserAgent(UA.operaWin), {
    browser: 'Opera',
    os: 'Windows',
    deviceType: 'desktop',
    label: 'Opera on Windows',
  })
  assert.deepEqual(describeUserAgent(UA.chromeOs), {
    browser: 'Chrome',
    os: 'ChromeOS',
    deviceType: 'desktop',
    label: 'Chrome on ChromeOS',
  })
})

test('describeUserAgent: missing or unknown agents', () => {
  const unknown = { browser: 'Unknown browser', os: 'Unknown OS', deviceType: 'unknown', label: 'Unknown device' }
  assert.deepEqual(describeUserAgent(''), unknown)
  assert.deepEqual(describeUserAgent(null), unknown)
  assert.deepEqual(describeUserAgent(undefined), unknown)
  const odd = describeUserAgent('curl/8.5.0')
  assert.equal(odd.browser, 'Browser')
  assert.equal(odd.os, 'Unknown OS')
  assert.equal(odd.deviceType, 'unknown')
  assert.equal(odd.label, 'Browser on Unknown OS')
})

test('publicSessionKey: stable, 24 hex chars, never the session id itself', async () => {
  const id = 'a'.repeat(64)
  const k1 = await publicSessionKey(id)
  const k2 = await publicSessionKey(id)
  assert.equal(k1, k2)
  assert.match(k1, /^[0-9a-f]{24}$/)
  assert.ok(!id.startsWith(k1))
  assert.notEqual(await publicSessionKey('b'.repeat(64)), k1)
})

test('shouldAlertNewSignIn: only untrusted devices on accounts that signed in before', () => {
  assert.equal(shouldAlertNewSignIn({ trusted: false, hadPriorSignIn: true, isAnonymous: false }), true)
  assert.equal(shouldAlertNewSignIn({ trusted: true, hadPriorSignIn: true, isAnonymous: false }), false)
  assert.equal(shouldAlertNewSignIn({ trusted: false, hadPriorSignIn: false, isAnonymous: false }), false)
  assert.equal(shouldAlertNewSignIn({ trusted: false, hadPriorSignIn: true, isAnonymous: true }), false)
})

test('shouldTouchLastActive: activity counts, invisible admin browsing does not (except on admin accounts)', () => {
  assert.equal(shouldTouchLastActive({ adminDevice: false, isAdmin: false }), true)
  assert.equal(shouldTouchLastActive({ adminDevice: false, isAdmin: true }), true)
  assert.equal(shouldTouchLastActive({ adminDevice: true, isAdmin: false }), false, 'admin browser on a holder account stays invisible')
  assert.equal(shouldTouchLastActive({ adminDevice: true, isAdmin: true }), true, "the owner's own admin account still records activity")
})

test('findSessionConflict: another running session blocks, the same one does not', () => {
  const rows = [
    { id: 7, kind: 'board', title: 'Algebra board' },
    { id: 9, kind: 'live', title: 'Live class' },
  ]
  assert.equal(findSessionConflict([], 7), null)
  assert.equal(findSessionConflict([], null), null)
  assert.deepEqual(findSessionConflict(rows, 7), rows[1])
  assert.deepEqual(findSessionConflict(rows, 9), rows[0])
  assert.deepEqual(findSessionConflict(rows, null), rows[0])
  assert.deepEqual(findSessionConflict(rows, 12), rows[0])
  assert.equal(findSessionConflict([{ id: 7, kind: 'board', title: 'x' }], 7), null)
  assert.equal(findSessionConflict([{ id: 7, kind: 'board', title: 'x' }], '7'), null, 'string ids compare as numbers')
})

test('formatSignInPlace', () => {
  assert.equal(formatSignInPlace('Cairo', 'EG'), 'Cairo, EG')
  assert.equal(formatSignInPlace(null, 'EG'), 'EG')
  assert.equal(formatSignInPlace('', ''), null)
  assert.equal(formatSignInPlace(null, null), null)
  assert.equal(formatSignInPlace('Giza', null), 'Giza')
})
