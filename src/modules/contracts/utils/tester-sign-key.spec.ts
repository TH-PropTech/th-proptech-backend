import { isTesterSignKeyValid } from './tester-sign-key'

const KEY = 'k'.repeat(32)

describe('isTesterSignKeyValid', () => {
  it('accepts the exact configured key', () => {
    expect(isTesterSignKeyValid(KEY, { TESTER_SIGN_KEY: KEY })).toBe(true)
  })

  it('rejects a wrong or missing key', () => {
    expect(isTesterSignKeyValid('x'.repeat(32), { TESTER_SIGN_KEY: KEY })).toBe(
      false
    )
    expect(isTesterSignKeyValid(undefined, { TESTER_SIGN_KEY: KEY })).toBe(
      false
    )
    expect(isTesterSignKeyValid('', { TESTER_SIGN_KEY: KEY })).toBe(false)
  })

  it('stays closed when the env key is unset or too short', () => {
    expect(isTesterSignKeyValid(KEY, {})).toBe(false)
    expect(isTesterSignKeyValid('short', { TESTER_SIGN_KEY: 'short' })).toBe(
      false
    )
  })
})
