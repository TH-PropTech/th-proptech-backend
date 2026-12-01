import type { Contract } from '../schemas/contract.schema'

export type TerminableContractFacts = Pick<
  Contract,
  'status' | 'signedByTenant' | 'signedByLandlord'
>

/** Trạng thái hợp đồng đã ký nhưng chưa kích hoạt vì tiền cọc chưa được ghi nhận. */
const UNPAID_STATUSES: readonly string[] = [
  'awaiting-signature',
  'deposit-pending',
  'fully-signed-pending-deposit',
]

/**
 * Đã ký đủ nhưng cọc chưa ghi nhận: hợp đồng đã giao kết (BLDS 2015 Điều 400 khoản 4, Điều 401),
 * nên không còn "hủy" mà chỉ chấm dứt, dù chưa `active`.
 */
export function isSignedUnpaid(contract: TerminableContractFacts): boolean {
  return (
    UNPAID_STATUSES.includes(contract.status ?? '') &&
    Boolean(contract.signedByTenant && contract.signedByLandlord)
  )
}

/** Hợp đồng chấm dứt được: đang hiệu lực, hoặc đã ký đủ nhưng chưa cọc. */
export function isTerminableContract(
  contract: TerminableContractFacts
): boolean {
  return contract.status === 'active' || isSignedUnpaid(contract)
}
