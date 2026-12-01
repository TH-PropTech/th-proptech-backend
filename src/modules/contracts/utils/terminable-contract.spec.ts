import type { Contract } from '../schemas/contract.schema'
import { isSignedUnpaid, isTerminableContract } from './terminable-contract'

type Status = NonNullable<Contract['status']>

const both = { signedByTenant: true, signedByLandlord: true }
const one = { signedByTenant: true, signedByLandlord: false }

describe('isTerminableContract', () => {
  it('lets an active contract be terminated', () => {
    expect(isTerminableContract({ status: 'active', ...one })).toBe(true)
  })

  it.each<Status>([
    'awaiting-signature',
    'deposit-pending',
    'fully-signed-pending-deposit',
  ])(
    'lets a fully signed %s contract be terminated (already concluded)',
    status => {
      expect(isTerminableContract({ status, ...both })).toBe(true)
      expect(isSignedUnpaid({ status, ...both })).toBe(true)
    }
  )

  it.each<Status>(['awaiting-signature', 'draft', 'deposit-pending'])(
    'keeps a %s contract signed by one party or none cancel-only',
    status => {
      expect(isTerminableContract({ status, ...one })).toBe(false)
      expect(
        isTerminableContract({
          status,
          signedByTenant: false,
          signedByLandlord: false,
        })
      ).toBe(false)
    }
  )

  it.each<Status>(['draft', 'cancelled', 'terminated', 'completed'])(
    'never terminates a %s contract',
    status => {
      expect(isTerminableContract({ status, ...both })).toBe(false)
    }
  )

  it('does not treat an active contract as signed-but-unpaid', () => {
    expect(isSignedUnpaid({ status: 'active', ...both })).toBe(false)
  })
})
