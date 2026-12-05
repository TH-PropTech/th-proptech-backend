import type { Contract } from '../schemas/contract.schema'

type LedgerContract = Pick<Contract, '_id' | 'ledgerStatus'>

/** Trạng thái chỉ có sau khi `contract.activated` đã được đưa vào outbox. */
const SENT_TO_LEDGER = new Set(['pending', 'confirmed', 'failed'])

/**
 * Hợp đồng chưa từng được đưa lên sổ cái (chưa ký đủ, ký đủ nhưng chưa cọc...) không có
 * `CONTRACT_<id>` trên chaincode: sự kiện hậu kích hoạt sẽ bị ERR_NOT_FOUND hoặc chờ mãi.
 * Bỏ qua neo sổ cái cho các hợp đồng này; lịch sử vẫn nằm đầy đủ trong MongoDB.
 */
export function isContractSentToLedger(contract: LedgerContract): boolean {
  return SENT_TO_LEDGER.has(contract.ledgerStatus ?? '')
}

/**
 * Sự kiện hậu kích hoạt (chấm dứt, phụ lục) phải chờ `contract.activated` lên sổ cái,
 * nếu không chaincode trả ERR_NOT_FOUND và sự kiện tiêu hao lượt thử.
 * Hợp đồng đã `confirmed` không cần chờ — hợp đồng cũ có thể không có hàng outbox kích hoạt.
 */
export function contractActivationDependency(
  contract: LedgerContract
): string[] {
  if (contract.ledgerStatus === 'confirmed') return []
  return [`contract:${contract._id.toHexString()}:contract.activated`]
}
