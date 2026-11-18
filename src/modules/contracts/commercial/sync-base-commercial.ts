import type {
  Contract,
  ContractCommercialDraft,
} from '../schemas/contract.schema'

type BaseCommercialColumns = Pick<
  Contract,
  | 'monthlyRent'
  | 'deposit'
  | 'paymentDay'
  | 'latePenaltyRate'
  | 'terminationNoticeDays'
  | 'durationMonths'
>

/**
 * Khi khóa nội dung, các điều khoản đã thương lượng (yêu cầu chỉnh sửa, biên tập
 * viên) trở thành nội dung hợp đồng chính thức. Ghi lại vào các cột gốc để mọi nơi
 * đọc thẳng cột (danh sách hợp đồng, so khớp tiền cọc, trợ lý AI) thấy cùng số với
 * bản PDF. Phụ lục sau khi ký vẫn chỉ phủ lên bằng `effectiveCommercial`.
 */
export function syncBaseCommercialColumns(
  contract: BaseCommercialColumns,
  commercial: ContractCommercialDraft
): void {
  contract.monthlyRent = commercial.monthlyRent
  contract.deposit = commercial.deposit
  contract.paymentDay = commercial.paymentDay
  contract.latePenaltyRate = commercial.latePenaltyRate
  contract.terminationNoticeDays = commercial.terminationNoticeDays
  contract.durationMonths = commercial.durationMonths
}
