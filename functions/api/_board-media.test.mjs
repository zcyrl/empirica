import test from 'node:test'
import assert from 'node:assert/strict'
import { isBoardMediaCall, pickMediaProvider } from './_board-media.js'

test('Cloudflare is the default board media provider', () => {
  assert.equal(pickMediaProvider(undefined, true, true), 'cloudflare')
  assert.equal(pickMediaProvider('', true, false), 'cloudflare')
  assert.equal(pickMediaProvider('CloudFlare ', true, true), 'cloudflare')
})

test('BOARD_MEDIA_PROVIDER=livekit switches back instantly', () => {
  assert.equal(pickMediaProvider('livekit', true, true), 'livekit')
  assert.equal(pickMediaProvider(' LiveKit', true, true), 'livekit')
})

test('falls back to the other provider when the chosen one is not configured', () => {
  assert.equal(pickMediaProvider('cloudflare', false, true), 'livekit')
  assert.equal(pickMediaProvider('livekit', true, false), 'cloudflare')
})

test('no provider configured: voice off, board still works', () => {
  assert.equal(pickMediaProvider('cloudflare', false, false), null)
  assert.equal(pickMediaProvider('livekit', false, false), null)
})

test('only board media signalling skips the D1 write limiter', () => {
  assert.equal(isBoardMediaCall('/api/boards/12/media/pull', 'POST'), true)
  assert.equal(isBoardMediaCall('/api/boards/12/media/pull', 'GET'), false)
  assert.equal(isBoardMediaCall('/api/boards/12/voice', 'POST'), false)
  assert.equal(isBoardMediaCall('/api/boards/12/assets', 'POST'), false)
  assert.equal(isBoardMediaCall('/api/boards/x/media/pull', 'POST'), false)
  assert.equal(isBoardMediaCall('/api/boards/12/media/pull/../../admin', 'POST'), false)
})
