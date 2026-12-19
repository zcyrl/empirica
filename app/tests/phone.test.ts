import test from 'node:test'
import assert from 'node:assert/strict'
import {
  formatNationalNumber,
  getPhoneCountry,
  maskForCountry,
  pickCountryForDial,
  validatePhoneNumber,
} from '../src/lib/phone.ts'

test('country dial lookup keeps a shared-code selection and otherwise picks the main country', () => {
  assert.equal(pickCountryForDial('20')?.iso2, 'EG')
  assert.equal(pickCountryForDial('1')?.iso2, 'US')
  assert.equal(pickCountryForDial('1', 'CA')?.iso2, 'CA')
  assert.equal(pickCountryForDial('44')?.iso2, 'GB')
  assert.equal(pickCountryForDial('999'), null)
})

test('Egypt mask is XXX-XXX-XXXX and formats/truncates the national number', () => {
  const egypt = getPhoneCountry('EG')!
  assert.equal(maskForCountry(egypt), 'XXX-XXX-XXXX')
  assert.equal(formatNationalNumber('1507519684', egypt.mask), '150-751-9684')
  assert.equal(formatNationalNumber('1507', egypt.mask), '150-7')
  assert.equal(formatNationalNumber('15075196841234567890', egypt.mask), '150-751-9684')
})

test('optional phone is valid when blank; partial and overlong numbers are rejected', () => {
  const egypt = getPhoneCountry('EG')!
  assert.deepEqual(validatePhoneNumber('20', '', egypt), {
    value: '',
    complete: true,
    error: null,
    country: egypt,
  })
  const partial = validatePhoneNumber('20', '1507', egypt)
  assert.equal(partial.complete, false)
  assert.match(partial.error ?? '', /10 digits/)
  const overlong = validatePhoneNumber('20', '150751968412345', egypt)
  assert.equal(overlong.complete, false)
  assert.match(overlong.error ?? '', /at most 10 digits/)
})

test('Egypt phone validation returns E.164 and enforces the mobile prefix', () => {
  const egypt = getPhoneCountry('EG')!
  const ok = validatePhoneNumber('20', '1507519684', egypt)
  assert.equal(ok.complete, true)
  assert.equal(ok.value, '+201507519684')
  assert.equal(ok.error, null)
  const badPrefix = validatePhoneNumber('20', '2507519684', egypt)
  assert.equal(badPrefix.complete, false)
  assert.match(badPrefix.error ?? '', /start with 10, 11, 12 or 15/)
})

test('other country masks validate their own digit count', () => {
  const us = pickCountryForDial('1')!
  assert.equal(maskForCountry(us), 'XXX-XXX-XXXX')
  assert.equal(validatePhoneNumber('1', '2015550123', us).value, '+12015550123')
  assert.equal(validatePhoneNumber('1', '201555012', us).complete, false)

  const sa = pickCountryForDial('966')!
  assert.equal(maskForCountry(sa), 'XX-XXX-XXXX')
  assert.equal(validatePhoneNumber('966', '512345678', sa).value, '+966512345678')

  assert.equal(validatePhoneNumber('999', '12345678', null).complete, false)
})
