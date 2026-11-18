import { ForbiddenException, NotFoundException } from '@nestjs/common'
import { ObjectId } from 'mongodb'
import type { Repository } from 'typeorm'
import type { Contract } from '../../contracts/schemas/contract.schema'
import type { LedgerEvidenceRef } from '../schemas/move-in-settlement.schema'
import {
  DEFAULT_MOVE_OUT_RESPONSE_DAYS,
  MAX_MOVE_OUT_RESPONSE_DAYS,
  MIN_MOVE_OUT_RESPONSE_DAYS,
} from './deposit-refund.constants'

export const DAY_MS = 24 * 60 * 60 * 1000
/** Nhắc chủ nhà và khách khi còn không quá khoảng này trước hạn hoàn cọc. */
export const REFUND_REMINDER_LEAD_MS = DAY_MS

const DUPLICATE_KEY_CODE = 11000

/** Vi phạm unique index của Mongo (hai yêu cầu cùng tạo một bản ghi một lúc). */
export function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === DUPLICATE_KEY_CODE
  )
}

export const addDays = (date: Date, days: number): Date =>
  new Date(date.getTime() + days * DAY_MS)

/**
 * Đọc `packageSnapshot.moveOutPolicy.responseDays` một cách phòng thủ: gói cũ hoặc
 * giá trị ngoài khoảng cho phép rơi về mặc định.
 */
export function resolveMoveOutResponseDays(snapshot: unknown): number {
  if (typeof snapshot !== 'object' || snapshot === null) {
    return DEFAULT_MOVE_OUT_RESPONSE_DAYS
  }
  const policy = (snapshot as { moveOutPolicy?: unknown }).moveOutPolicy
  if (typeof policy !== 'object' || policy === null) {
    return DEFAULT_MOVE_OUT_RESPONSE_DAYS
  }
  const days = (policy as { responseDays?: unknown }).responseDays
  return typeof days === 'number' &&
    Number.isInteger(days) &&
    days >= MIN_MOVE_OUT_RESPONSE_DAYS &&
    days <= MAX_MOVE_OUT_RESPONSE_DAYS
    ? days
    : DEFAULT_MOVE_OUT_RESPONSE_DAYS
}

export function pendingEvidence(
  manifestVersion: number,
  manifestHash: string
): LedgerEvidenceRef {
  return {
    manifestVersion,
    manifestHash,
    ledgerStatus: 'pending',
    txHash: null,
    blockNumber: null,
    recordedAt: new Date(),
  }
}

export async function loadContract(
  repo: Repository<Contract>,
  contractId: string
): Promise<Contract> {
  if (!ObjectId.isValid(contractId))
    throw new NotFoundException('CONTRACT_NOT_FOUND')
  const contract = await repo.findOne({
    where: { _id: new ObjectId(contractId) },
  })
  if (!contract) throw new NotFoundException('CONTRACT_NOT_FOUND')
  return contract
}

export const isPartyOf = (
  record: { tenantId: string; landlordId: string },
  actorId: string
): boolean => actorId === record.tenantId || actorId === record.landlordId

export function assertPartyOrStaff(
  record: { tenantId: string; landlordId: string },
  actorId: string,
  isStaff: boolean,
  code: string
): void {
  if (!isStaff && !isPartyOf(record, actorId))
    throw new ForbiddenException(code)
}

/**
 * Hợp đồng chấm dứt khi khách chưa nhận nhà: đã có bản ghi nhận nhà nhưng chủ nhà
 * chưa ghi biên bản bàn giao. Chưa giao nhà thì không có gì để trả, nên bỏ bước
 * biên bản trả nhà, nhả căn ngay và cho lập bảng khấu trừ cọc.
 *
 * Nguồn (danh mục `GET /legal-sources`, khóa `civil-code-2015`, `housing-law-2023`):
 * - Khoản 2 Điều 328 Bộ luật Dân sự 2015 (Luật số 91/2015/QH13): cọc được trả lại,
 *   thuộc về bên nhận cọc, hoặc bên nhận cọc trả thêm khoản tương đương, tùy bên từ
 *   chối thực hiện hợp đồng, trừ thỏa thuận khác. Điều luật không đòi bàn giao tài sản.
 * - Điều 171, 172 Luật Nhà ở 2023 (Luật số 27/2023/QH15): chấm dứt hợp đồng thuê nhà ở.
 * - Thực tế xét xử: tòa xử lý cọc theo thỏa thuận chấm dứt và lỗi của bên từ chối,
 *   không theo việc đã bàn giao nhà (vd. plo.vn "Đơn phương chấm dứt hợp đồng thuê
 *   nhà, có đòi lại được tiền đặt cọc?").
 *
 * Không có bản ghi nhận nhà (hợp đồng cũ) thì không suy ra là chưa nhận nhà.
 */
export function isTerminatedBeforeMoveIn(
  contractStatus: string | null | undefined,
  moveIn: { handover?: unknown } | null | undefined
): boolean {
  return contractStatus === 'terminated' && Boolean(moveIn) && !moveIn?.handover
}
