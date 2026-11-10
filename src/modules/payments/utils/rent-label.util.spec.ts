import { describe, expect, it } from 'vitest'
import { rentPeriodLabel } from './rent-label.util'

describe('rentPeriodLabel', () => {
  it('formats a valid period key', () => {
    expect(rentPeriodLabel('2028-05')).toBe('Tiền thuê tháng 05/2028')
  })
  it('handles December boundary', () => {
    expect(rentPeriodLabel('2028-12')).toBe('Tiền thuê tháng 12/2028')
  })
  it.each(['', '2028-13', '2028-00', 'FEE:x', '2028-5'])(
    'falls back for malformed %j',
    key => {
      expect(rentPeriodLabel(key)).toBe('Tiền thuê')
    }
  )
  it('falls back for null and undefined', () => {
    expect(rentPeriodLabel(null)).toBe('Tiền thuê')
    expect(rentPeriodLabel(undefined)).toBe('Tiền thuê')
  })
})
