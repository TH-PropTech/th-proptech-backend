import type { ObjectId } from 'typeorm'

/** Phân loại bản ghi kiểm toán cấu hình; mọi truy vấn đọc bắt buộc lọc theo scope. */
export type ConfigAuditScope =
  | 'contract-layout'
  | 'contract-template'
  | 'platform-fee'
  | 'rental-flow'

/**
 * Kiểm toán thay đổi cấu hình quản trị (chỉ ghi nối đuôi, không sửa/xóa).
 * Hợp nhất ContractLayoutAudit, ContractTemplateAudit, PlatformFeeAudit, RentalFlowAudit.
 * `key` = profileKey | templateKey | scheduleId | targetId tùy `scope`.
 *
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-AUD: đã chuyển sang `ActivityLog` với `kind: 'config-audit'` (`activity_logs`,
 * migration 031). Lớp này chỉ còn làm kiểu của hình JSON cũ (`ConfigAuditService`, mapper);
 * không đăng ký `forFeature`. Collection `config_audits` không bị xóa.
 */
export class ConfigAudit {
  _id!: ObjectId

  scope!: ConfigAuditScope

  key!: string

  version?: number | null

  action!: string

  actorId!: string

  reason?: string | null

  beforeHash?: string | null

  afterHash?: string | null

  /** Chỉ dùng cho scope `rental-flow` (profile | assignment | contract | execution-policy). */
  targetType?: string | null

  /** Trường riêng theo scope: deniedField, reviewReference, metadata, changedFields, hoặc details của rental-flow. */
  details?: Record<string, unknown> | null

  createdAt!: Date
}
