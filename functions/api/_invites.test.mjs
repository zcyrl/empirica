import test from 'node:test'
import assert from 'node:assert/strict'
import { isScope, safeEqual, shareSig, signInvite, verifyInvite, verifyShareSig } from './_invites.js'

const SECRET = 'test-secret-0123456789abcdef'
const NOW = 1_800_000_000_000

test('a fresh invite verifies for its own scope and nonce', async () => {
  const t = await signInvite(SECRET, 'board:42', 'nonceA', NOW + 60_000)
  assert.match(t, /^[0-9a-z]+\.[A-Za-z0-9_-]{43}$/)
  const r = await verifyInvite(SECRET, 'board:42', 'nonceA', t, NOW)
  assert.equal(r.ok, true)
})

test('an invite is useless for another session, another kind, after reset, or with another key', async () => {
  const t = await signInvite(SECRET, 'board:42', 'nonceA', NOW + 60_000)
  assert.deepEqual(await verifyInvite(SECRET, 'board:43', 'nonceA', t, NOW), { ok: false, reason: 'invalid' })
  assert.deepEqual(await verifyInvite(SECRET, 'live:42', 'nonceA', t, NOW), { ok: false, reason: 'invalid' })
  assert.deepEqual(await verifyInvite(SECRET, 'board:42', 'nonceB', t, NOW), { ok: false, reason: 'invalid' }, 'reset kills old links')
  assert.deepEqual(await verifyInvite('another-secret-0123456789', 'board:42', 'nonceA', t, NOW), { ok: false, reason: 'invalid' })
})

test('expired invites are refused, and the expiry cannot be extended by editing it', async () => {
  const t = await signInvite(SECRET, 'live:7', 'n', NOW + 1000)
  assert.deepEqual(await verifyInvite(SECRET, 'live:7', 'n', t, NOW + 2000), { ok: false, reason: 'expired' })
  const [, sig] = t.split('.')
  const forged = `${Math.floor((NOW + 10 ** 9) / 1000).toString(36)}.${sig}`
  assert.deepEqual(await verifyInvite(SECRET, 'live:7', 'n', forged, NOW + 2000), { ok: false, reason: 'invalid' })
})

test('malformed tokens are refused without crashing', async () => {
  for (const bad of [undefined, null, '', 'abc', 'x.y', '../../etc', 'a'.repeat(500), 42])
    assert.equal((await verifyInvite(SECRET, 'board:1', 'n', bad, NOW)).ok, false)
})

test('share signatures bind kind and id', async () => {
  const k = await shareSig(SECRET, 'board', 42)
  assert.equal(k.length, 22)
  assert.equal(await verifyShareSig(SECRET, 'board', 42, k), true)
  assert.equal(await verifyShareSig(SECRET, 'board', 43, k), false)
  assert.equal(await verifyShareSig(SECRET, 'live', 42, k), false)
  assert.equal(await verifyShareSig(SECRET, 'board', 42, k.slice(0, 21) + 'x'), false)
  assert.equal(await verifyShareSig(SECRET, 'board', 42, undefined), false)
})

test('scopes and constant-time compare', () => {
  assert.equal(isScope('board:12'), true)
  assert.equal(isScope('live:3'), true)
  assert.equal(isScope('board:0'), false)
  assert.equal(isScope('board:1;DROP'), false)
  assert.equal(isScope('admin:1'), false)
  assert.equal(safeEqual('abc', 'abc'), true)
  assert.equal(safeEqual('abc', 'abd'), false)
  assert.equal(safeEqual('abc', 'ab'), false)
})
