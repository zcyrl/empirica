import test from 'node:test'
import assert from 'node:assert/strict'
import { EXACT_CHECK_RATIO, storageCheckMode } from './_board-storage.js'

const MB = 1024 * 1024
const LIMIT = 500 * MB

test('well below the cap the D1 counter alone decides (fast)', () => {
  assert.equal(storageCheckMode(0, 1 * MB, LIMIT), 'fast')
  assert.equal(storageCheckMode(100 * MB, 2_000_000, LIMIT), 'fast')
})

test('the exact check starts at 90% of the cap', () => {
  assert.equal(EXACT_CHECK_RATIO, 0.9)
  const edge = LIMIT * EXACT_CHECK_RATIO
  assert.equal(storageCheckMode(edge - 1 * MB, 1 * MB, LIMIT), 'fast') // lands exactly on 90%
  assert.equal(storageCheckMode(edge - 1 * MB, 1 * MB + 1, LIMIT), 'exact')
  assert.equal(storageCheckMode(LIMIT, 1, LIMIT), 'exact')
  assert.equal(storageCheckMode(LIMIT * 2, 1 * MB, LIMIT), 'exact')
})

test('unknown or broken inputs always take the exact path', () => {
  assert.equal(storageCheckMode(null, 1 * MB, LIMIT), 'exact')
  assert.equal(storageCheckMode(undefined, 1 * MB, LIMIT), 'exact')
  assert.equal(storageCheckMode(Number.NaN, 1 * MB, LIMIT), 'exact')
  assert.equal(storageCheckMode(0, 0, LIMIT), 'exact') // size unknown
  assert.equal(storageCheckMode(0, -5, LIMIT), 'exact')
  assert.equal(storageCheckMode(0, Number.NaN, LIMIT), 'exact')
  assert.equal(storageCheckMode(0, 1 * MB, 0), 'exact')
  assert.equal(storageCheckMode(0, 1 * MB, Number.NaN), 'exact')
})

test('a negative counter is treated as zero', () => {
  assert.equal(storageCheckMode(-10 * MB, 1 * MB, LIMIT), 'fast')
})
