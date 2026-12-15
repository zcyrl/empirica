import test from 'node:test'
import assert from 'node:assert/strict'
import { studentCodeForId, isStudentCode, levelSegment, retitleStudentCode } from './_student-id.js'

test('user id is stable for the same user id and level', async () => {
  const first = await studentCodeForId('76846e39-25dd-4106-a26f-bfaa8f6c8aaf')
  const second = await studentCodeForId('76846e39-25dd-4106-a26f-bfaa8f6c8aaf')
  assert.equal(first, second)
})

test('user ids match the level-segment format', async () => {
  const code = await studentCodeForId('1ac9ccf9-f7da-4d95-817a-5184b29484f9', 'STU')
  assert.match(code, /^EMP-STU-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/)
  assert.equal(isStudentCode(code), true)
})

test('the level segment changes with the level, the suffix does not', async () => {
  const id = '1ac9ccf9-f7da-4d95-817a-5184b29484f9'
  const stu = await studentCodeForId(id, 'STU')
  const tea = await studentCodeForId(id, 'TEA')
  assert.equal(stu.slice(8), tea.slice(8))
  assert.equal(retitleStudentCode(stu, 'TEA'), tea)
  assert.equal(retitleStudentCode(tea, 'ADM'), await studentCodeForId(id, 'ADM'))
})

test('levelSegment maps roles and admins', () => {
  assert.equal(levelSegment('student', 0), 'STU')
  assert.equal(levelSegment('teacher', 0), 'TEA')
  assert.equal(levelSegment('therapist', 0), 'THE')
  assert.equal(levelSegment('student', 1), 'ADM')
  assert.equal(levelSegment(undefined, undefined), 'STU')
})

test('legacy ids are accepted and retitled in place', () => {
  const legacy = 'EMP-9TAM-S8AY-PTAW'
  assert.equal(isStudentCode(legacy), true)
  assert.equal(retitleStudentCode(legacy, 'STU'), 'EMP-STU-9TAM-S8AY-PTAW')
  assert.equal(retitleStudentCode('not-an-id', 'STU'), 'not-an-id')
})

test('user ids are unique for different users', async () => {
  const codes = new Set()
  for (let i = 0; i < 1000; i++) {
    codes.add(await studentCodeForId(`test-user-${i}`))
  }
  assert.equal(codes.size, 1000)
})

test('malformed user ids are rejected', () => {
  assert.equal(isStudentCode(''), false)
  assert.equal(isStudentCode('EMP-1234-5678-90IL'), false)
  assert.equal(isStudentCode('STU-1234-5678-90AB'), false)
  assert.equal(isStudentCode('EMP-XXX-1234-5678-90AB'), false)
  assert.equal(isStudentCode(null), false)
})
