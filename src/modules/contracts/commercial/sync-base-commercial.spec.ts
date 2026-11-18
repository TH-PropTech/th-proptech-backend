import { syncBaseCommercialColumns } from './sync-base-commercial'

describe('syncBaseCommercialColumns', () => {
  it('copies the negotiated terms into the base columns', () => {
    const columns = {
      monthlyRent: 10_000_000,
      deposit: 10_000_000,
      paymentDay: 1,
      latePenaltyRate: 0,
      terminationNoticeDays: 30,
      durationMonths: 12,
    }

    syncBaseCommercialColumns(columns, {
      monthlyRent: 8_000_000,
      deposit: 6_000_000,
      paymentDay: 5,
      latePenaltyRate: 10,
      terminationNoticeDays: 45,
      durationMonths: 6,
    })

    expect(columns).toEqual({
      monthlyRent: 8_000_000,
      deposit: 6_000_000,
      paymentDay: 5,
      latePenaltyRate: 10,
      terminationNoticeDays: 45,
      durationMonths: 6,
    })
  })
})
