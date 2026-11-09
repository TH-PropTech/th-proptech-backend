import type { ObjectId } from 'typeorm'

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-LOG: gộp vào `ActivityLog` (collection `activity_logs`, `kind: 'blockchain'`).
 * Giữ lại để đọc collection cũ và migration 023. Không đăng ký forFeature, không ghi mới.
 */
export class BlockchainLog {
  _id!: ObjectId

  action!: string

  contractId!: string | null

  paymentId!: string | null

  depositId?: string | null

  /** PROP-399 D6: tham chiếu tra cứu bổ sung cho Audit Center — tùy chọn, chỉ phục vụ lookup. */
  governanceSnapshotId?: string | null

  settlementId?: string | null

  handoverRevision?: number | null

  schemaVersion?: number | null

  payloadHash?: string | null

  eventType?: string

  networkMode?: 'simulation' | 'fabric'

  status?: 'pending' | 'confirmed' | 'failed'

  retryCount?: number | null

  txHash!: string

  blockNumber!: number | null

  network!: string

  details!: Record<string, unknown>

  createdAt!: Date
}
