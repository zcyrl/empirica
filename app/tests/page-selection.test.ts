import test from 'node:test'
import assert from 'node:assert/strict'
import { parsePageSelection } from '../src/components/board/pageSelection.ts'

test('parsePageSelection handles ranges, single pages and spacing', () => {
  assert.deepEqual(parsePageSelection('1-3, 5, 8 - 10', 12), { pages: [0, 1, 2, 4, 7, 8, 9], error: null })
})

test('parsePageSelection deduplicates and sorts pages', () => {
  assert.deepEqual(parsePageSelection('6, 1-2, 2', 6), { pages: [0, 1, 5], error: null })
})

test('parsePageSelection rejects empty, invalid and out-of-range input', () => {
  assert.match(parsePageSelection('', 5).error || '', /at least one/)
  assert.match(parsePageSelection('abc', 5).error || '', /not a page or range/)
  assert.match(parsePageSelection('0-2', 5).error || '', /between 1 and 5/)
  assert.match(parsePageSelection('1-6', 5).error || '', /between 1 and 5/)
})
