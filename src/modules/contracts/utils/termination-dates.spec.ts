import {
  formatVietnamDate,
  startOfDayVietnam,
  addDaysVietnam,
  calculateNoticeDaysApplied,
  calculateEarliestEffectiveDate,
  validateTerminationEffectiveDate,
} from './termination-dates'

describe('termination-dates', () => {
  describe('calculateNoticeDaysApplied', () => {
    it('enforces 30 days minimum when notice < 30', () => {
      expect(calculateNoticeDaysApplied(15)).toBe(30)
      expect(calculateNoticeDaysApplied(0)).toBe(30)
      expect(calculateNoticeDaysApplied(null)).toBe(30)
      expect(calculateNoticeDaysApplied(undefined)).toBe(30)
    })

    it('returns 30 days when notice = 30', () => {
      expect(calculateNoticeDaysApplied(30)).toBe(30)
    })

    it('returns contract notice days when notice > 30', () => {
      expect(calculateNoticeDaysApplied(45)).toBe(45)
      expect(calculateNoticeDaysApplied(60)).toBe(60)
    })
  })

  describe('startOfDayVietnam and addDaysVietnam', () => {
    it('normalizes to 00:00:00 UTC for Vietnam calendar day', () => {
      // 2026-11-10T15:30:00Z is 2026-11-10 22:30 in Vietnam (+7)
      const date1 = new Date('2026-11-10T15:30:00Z')
      expect(formatVietnamDate(date1)).toBe('2026-11-10')
      expect(startOfDayVietnam(date1).toISOString()).toBe(
        '2026-11-10T00:00:00.000Z'
      )

      // 2026-11-10T17:30:00Z is 2026-11-11 00:30 in Vietnam (+7)
      const date2 = new Date('2026-11-10T17:30:00Z')
      expect(formatVietnamDate(date2)).toBe('2026-11-11')
      expect(startOfDayVietnam(date2).toISOString()).toBe(
        '2026-11-11T00:00:00.000Z'
      )
    })

    it('adds days correctly across month boundary', () => {
      const nov15 = new Date('2026-11-15T00:00:00Z')
      const dec15 = addDaysVietnam(nov15, 30)
      expect(formatVietnamDate(dec15)).toBe('2026-12-15')
    })
  })

  describe('calculateEarliestEffectiveDate', () => {
    it('calculates deliveredAt + max(notice, 30) days', () => {
      const deliveredAt = new Date('2026-11-01T08:00:00Z')
      // default notice 30 days -> 2026-12-01
      const earliest30 = calculateEarliestEffectiveDate(deliveredAt, 20)
      expect(formatVietnamDate(earliest30)).toBe('2026-12-01')

      // contract notice 45 days -> 2026-12-16
      const earliest45 = calculateEarliestEffectiveDate(deliveredAt, 45)
      expect(formatVietnamDate(earliest45)).toBe('2026-12-16')
    })
  })

  describe('validateTerminationEffectiveDate', () => {
    const today = new Date('2026-11-01T08:00:00Z')

    describe('unilateral mode', () => {
      it('rejects when effective date is too short (< 30 days)', () => {
        const result = validateTerminationEffectiveDate({
          mode: 'unilateral',
          deliveredAt: today,
          contractNoticeDays: 30,
          effectiveDate: new Date('2026-11-20T00:00:00Z'),
        })

        expect(result.valid).toBe(false)
        expect(result.errorCode).toBe('TERMINATION_NOTICE_TOO_SHORT')
        expect(result.earliestEffectiveDate).toBeDefined()
        expect(formatVietnamDate(result.earliestEffectiveDate!)).toBe(
          '2026-12-01'
        )
      })

      it('accepts when effective date equals earliest effective date (= 30 days)', () => {
        const result = validateTerminationEffectiveDate({
          mode: 'unilateral',
          deliveredAt: today,
          contractNoticeDays: 30,
          effectiveDate: new Date('2026-12-01T00:00:00Z'),
        })

        expect(result.valid).toBe(true)
        expect(result.errorCode).toBeUndefined()
      })

      it('accepts when effective date > earliest effective date', () => {
        const result = validateTerminationEffectiveDate({
          mode: 'unilateral',
          deliveredAt: today,
          contractNoticeDays: 30,
          effectiveDate: new Date('2026-12-10T00:00:00Z'),
        })

        expect(result.valid).toBe(true)
      })

      it('enforces higher contract notice days (> 30 days)', () => {
        const result = validateTerminationEffectiveDate({
          mode: 'unilateral',
          deliveredAt: today,
          contractNoticeDays: 45,
          effectiveDate: new Date('2026-12-05T00:00:00Z'), // only 34 days
        })

        expect(result.valid).toBe(false)
        expect(result.errorCode).toBe('TERMINATION_NOTICE_TOO_SHORT')
        expect(formatVietnamDate(result.earliestEffectiveDate!)).toBe(
          '2026-12-16'
        )
      })

      it('rejects an effective date after the contract end date', () => {
        const result = validateTerminationEffectiveDate({
          mode: 'unilateral',
          deliveredAt: today,
          contractNoticeDays: 30,
          contractEndDate: new Date('2027-01-31T00:00:00Z'),
          effectiveDate: new Date('2027-11-23T00:00:00Z'),
        })

        expect(result.valid).toBe(false)
        expect(result.errorCode).toBe('TERMINATION_EFFECTIVE_DATE_AFTER_END')
      })

      it('accepts an effective date on the contract end date', () => {
        const result = validateTerminationEffectiveDate({
          mode: 'unilateral',
          deliveredAt: today,
          contractNoticeDays: 30,
          contractEndDate: new Date('2027-01-31T00:00:00Z'),
          effectiveDate: new Date('2027-01-31T00:00:00Z'),
        })

        expect(result.valid).toBe(true)
      })

      it('rejects a notice when the contract ends before the notice period', () => {
        const result = validateTerminationEffectiveDate({
          mode: 'unilateral',
          deliveredAt: today,
          contractNoticeDays: 30,
          contractEndDate: new Date('2026-11-15T00:00:00Z'),
          effectiveDate: new Date('2026-12-01T00:00:00Z'),
        })

        expect(result.valid).toBe(false)
        expect(result.errorCode).toBe('TERMINATION_CONTRACT_ENDS_BEFORE_NOTICE')
      })
    })

    describe('agreement mode', () => {
      const contractEndDate = new Date('2027-11-01T00:00:00Z')

      it('accepts valid date between today and endDate', () => {
        const result = validateTerminationEffectiveDate({
          mode: 'agreement',
          deliveredAt: today,
          contractEndDate,
          effectiveDate: new Date('2026-11-15T00:00:00Z'),
        })

        expect(result.valid).toBe(true)
      })

      it('accepts today as effective date for agreement', () => {
        const result = validateTerminationEffectiveDate({
          mode: 'agreement',
          deliveredAt: today,
          contractEndDate,
          effectiveDate: today,
        })

        expect(result.valid).toBe(true)
      })

      it('rejects date in the past', () => {
        const result = validateTerminationEffectiveDate({
          mode: 'agreement',
          deliveredAt: today,
          contractEndDate,
          effectiveDate: new Date('2026-10-31T00:00:00Z'),
        })

        expect(result.valid).toBe(false)
        expect(result.errorCode).toBe('TERMINATION_EFFECTIVE_DATE_IN_PAST')
      })

      it('rejects date after contract endDate', () => {
        const result = validateTerminationEffectiveDate({
          mode: 'agreement',
          deliveredAt: today,
          contractEndDate,
          effectiveDate: new Date('2027-11-02T00:00:00Z'),
        })

        expect(result.valid).toBe(false)
        expect(result.errorCode).toBe('TERMINATION_EFFECTIVE_DATE_INVALID')
      })
    })
  })
})
