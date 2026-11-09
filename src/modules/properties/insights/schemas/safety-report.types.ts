import type { ObjectId } from 'typeorm'

export type SafetyReportCategory =
  | 'fake_listing'
  | 'external_payment'
  | 'wrong_info'
  | 'harassment'
  | 'spam'
  | 'danger'

export type SafetyReportTargetType = 'listing' | 'user' | 'message'

export type SafetyReportRiskLevel = 'low' | 'medium' | 'high' | 'critical'

export type SafetyReportStatus =
  | 'pending'
  | 'investigating'
  | 'resolved'
  | 'dismissed'
  | 'appealed'

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-RVC: dữ liệu nay nằm ở `ReviewCase{kind:'safety'}` (collection
 * `review_cases`). Giữ lại làm kiểu hình trả về và để migration 015 / rollback
 * tham chiếu collection cũ `safety_reports`; entity này KHÔNG còn nằm trong
 * `TypeOrmModule.forFeature`.
 */
export class SafetyReport {
  _id!: ObjectId

  reporterId!: string

  reporterRole!: string

  targetType!: SafetyReportTargetType

  targetId!: string

  targetTitle?: string

  category!: SafetyReportCategory

  description!: string

  evidenceUrls!: string[]

  riskLevel!: SafetyReportRiskLevel

  status!: SafetyReportStatus

  resolutionCode?: string

  resolutionNote?: string

  assignedTo?: string

  assignedAt?: Date

  resolvedBy?: string

  resolvedAt?: Date

  isTargetHidden!: boolean

  appealReason?: string

  appealedAt?: Date

  createdAt!: Date

  updatedAt!: Date
}
