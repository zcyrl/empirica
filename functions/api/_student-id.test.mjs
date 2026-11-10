import test from 'node:test'
import assert from 'node:assert/strict'
import { studentCodeForId, isStudentCode } from './_student-id.js'

test('student code is stable for the same user id', async () => {
  const first = await studentCodeForId('76846e39-25dd-4106-a26f-bfaa8f6c8aaf')
  const second = await studentCodeForId('76846e39-25dd-4106-a26f-bfaa8f6c8aaf')
  assert.equal(first, second)
})

test('student codes match the public format', async () => {
  const code = await studentCodeForId('1ac9ccf9-f7da-4d95-817a-5184b29484f9')
  assert.match(code, /^EMP-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/)
  assert.equal(isStudentCode(code), true)
})

test('student codes are unique for different users', async () => {
  const codes = new Set()
  for (let i = 0; i < 1000; i++) {
    codes.add(await studentCodeForId(`test-user-${i}`))
  }
  assert.equal(codes.size, 1000)
})

test('malformed student codes are rejected', () => {
  assert.equal(isStudentCode(''), false)
  assert.equal(isStudentCode('EMP-1234-5678-90IL'), false)
  assert.equal(isStudentCode('STU-1234-5678-90AB'), false)
  assert.equal(isStudentCode(null), false)
})
