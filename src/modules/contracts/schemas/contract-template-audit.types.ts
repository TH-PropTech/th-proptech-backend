import type { ObjectId } from 'typeorm'

export type ContractTemplateAuditAction =
  | 'draft-created'
  | 'draft-updated'
  | 'validated'
  | 'published'
  | 'legal-release-published'
  | 'protected-change-denied'

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — Đã hợp nhất vào `ConfigAudit` (scope 'contract-template') trong activity-log; giữ lại để đọc collection cũ và migration 010. Không đăng ký forFeature, không ghi mới.
 */
export class ContractTemplateAudit {
  _id!: ObjectId

  templateKey!: string

  version!: number

  action!: ContractTemplateAuditAction

  actorId!: string

  reason?: string | null

  beforeHash?: string | null

  afterHash?: string | null

  reviewReference?: string | null

  deniedField?: string | null

  metadata?: Record<string, string> | null

  createdAt!: Date
}
