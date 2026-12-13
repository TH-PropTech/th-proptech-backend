import type { Contract } from '../schemas/contract.schema'

/**
 * Hợp đồng khóa bằng mẫu có cờ `moveOutReleaseOnRecord` thì mở lại căn ngay khi
 * biên bản trả nhà được ghi sau chấm dứt; mẫu cũ chờ biên bản hoàn tất (Điều 9 khoản 6.a cũ).
 * Dùng cờ chụp lúc tạo hợp đồng vì số phiên bản mẫu khác nhau giữa các môi trường.
 */
export function releasesOnMoveOutRecorded(
  contract: Pick<Contract, 'contractTemplateRef'>
): boolean {
  return contract.contractTemplateRef?.moveOutReleaseOnRecord === true
}
