import test from 'node:test'
import assert from 'node:assert/strict'
import { examSessionError } from './_course-sessions.js'

test('course exam sessions accept valid sessions for every board', () => {
  assert.equal(examSessionError('Cambridge', 'May/Jun 2027'), null)
  assert.equal(examSessionError('Cambridge', 'Oct/Nov 2027'), null)
  assert.equal(examSessionError('Edexcel', 'Jan 2027'), null)
  assert.equal(examSessionError('Edexcel', 'May/Jun 2027'), null)
  assert.equal(examSessionError('AQA', 'Oct/Nov 2027'), null)
  assert.equal(examSessionError('OCR', 'May/Jun 2028'), null)
  assert.equal(examSessionError('Cambridge', null), null)
  assert.equal(examSessionError('Cambridge', ''), null)
})

test('course exam sessions reject January for non-Edexcel boards and bad labels', () => {
  assert.match(examSessionError('Cambridge', 'Jan 2027') || '', /January/)
  assert.match(examSessionError('AQA', 'Jan 2028') || '', /January/)
  assert.match(examSessionError('OCR', 'Jan 2027') || '', /January/)
  assert.match(examSessionError('Cambridge', 'Spring 2027') || '', /May\/Jun 2027/)
  assert.match(examSessionError('Edexcel', '2027-05') || '', /May\/Jun 2027/)
})
