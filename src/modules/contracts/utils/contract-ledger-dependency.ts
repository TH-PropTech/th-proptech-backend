import type { Contract } from '../schemas/contract.schema'

/**
 * Sự kiện hậu kích hoạt (chấm dứt, phụ lục) phải chờ `contract.activated` lên sổ cái,
 * nếu không chaincode trả ERR_NOT_FOUND và sự kiện tiêu hao lượt thử.
 * Hợp đồng đã `confirmed` không cần chờ — hợp đồng cũ có thể không có hàng outbox kích hoạt.
 */
export function contractActivationDependency(
  contract: Pick<Contract, '_id' | 'ledgerStatus'>
): string[] {
  if (contract.ledgerStatus === 'confirmed') return []
  return [`contract:${contract._id.toHexString()}:contract.activated`]
}
