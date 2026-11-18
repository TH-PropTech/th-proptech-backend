import { computeLeaseEndDate } from './lease-end-date'

describe('computeLeaseEndDate', () => {
  it('adds the lease months to the start date', () => {
    expect(computeLeaseEndDate(new Date(2026, 10, 18), 3).toDateString()).toBe(
      new Date(2027, 1, 18).toDateString()
    )
    expect(
      computeLeaseEndDate('2026-11-18T00:00:00.000Z', 12).getUTCFullYear()
    ).toBe(2027)
  })

  it('does not change the start date it was given', () => {
    const start = new Date(2026, 10, 18)
    computeLeaseEndDate(start, 6)
    expect(start.toDateString()).toBe(new Date(2026, 10, 18).toDateString())
  })
})
