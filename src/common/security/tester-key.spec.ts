import { isTesterKeyValid } from './tester-key'

const KEY = 'k'.repeat(32)

describe('isTesterKeyValid', () => {
  it('accepts the exact configured key', () => {
    expect(isTesterKeyValid(KEY, { TESTER_SIGN_KEY: KEY })).toBe(true)
  })

  it('rejects a wrong or missing key', () => {
    expect(isTesterKeyValid('x'.repeat(32), { TESTER_SIGN_KEY: KEY })).toBe(
      false
    )
    expect(isTesterKeyValid(undefined, { TESTER_SIGN_KEY: KEY })).toBe(false)
    expect(isTesterKeyValid('', { TESTER_SIGN_KEY: KEY })).toBe(false)
  })

  it('stays closed when the env key is unset or too short', () => {
    expect(isTesterKeyValid(KEY, {})).toBe(false)
    expect(isTesterKeyValid('short', { TESTER_SIGN_KEY: 'short' })).toBe(false)
  })
})
