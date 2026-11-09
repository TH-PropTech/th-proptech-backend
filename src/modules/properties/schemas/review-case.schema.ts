import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ObjectId,
  ObjectIdColumn,
  UpdateDateColumn,
} from 'typeorm'

/** Phân loại hàng đợi kiểm duyệt; mọi truy vấn bắt buộc lọc theo kind. */
export type ReviewCaseKind = 'listing' | 'safety'

/**
 * Hàng đợi kiểm duyệt hợp nhất: ListingReviewCase (kind 'listing') và
 * SafetyReport (kind 'safety'); giữ `_id` cũ (migration 015).
 *
 * `status` của hai miền khác nhau (ListingReviewStatus / SafetyReportStatus),
 * nên mọi lọc theo `status` PHẢI đi kèm `kind`. Trường riêng của từng loại là
 * tùy chọn; phản hồi ánh xạ về hình cũ và bỏ `kind` (xem review-case.mapper.ts).
 *
 * Chỉ mục: `(kind, status, createdAt)` phục vụ hàng đợi và "báo cáo của tôi".
 * Hai entity cũ không có unique/TTL nên không cần tái tạo unique nào.
 */
@Entity('review_cases')
// Tên trùng migration 015 (REVIEW_CASE_INDEXES).
@Index('review_cases_kind_status_created_at', ['kind', 'status', 'createdAt'])
export class ReviewCase {
  @ObjectIdColumn()
  _id!: ObjectId

  @Column({ type: 'string' })
  kind!: ReviewCaseKind

  @Column({ type: 'string' })
  status!: ListingReviewStatus | SafetyReportStatus

  // --- Trường riêng của kind='listing' ---

  @Column({ nullable: true })
  apartmentId?: string

  @Column({ nullable: true })
  type?: ListingReviewType

  @Column({ nullable: true })
  confidence?: number

  @Column({ nullable: true })
  relatedApartmentId?: string | null

  @Column({ nullable: true })
  evidence?: string

  @Column({ nullable: true })
  reviewedBy?: string | null

  @Column({ nullable: true })
  reviewedAt?: Date | null

  // --- Trường riêng của kind='safety' ---

  @Column({ nullable: true })
  reporterId?: string

  @Column({ nullable: true })
  reporterRole?: string

  @Column({ nullable: true })
  targetType?: SafetyReportTargetType

  @Column({ nullable: true })
  targetId?: string

  @Column({ nullable: true })
  targetTitle?: string

  @Column({ nullable: true })
  category?: SafetyReportCategory

  @Column({ nullable: true })
  description?: string

  @Column('array', { nullable: true })
  evidenceUrls?: string[]

  @Column({ nullable: true })
  riskLevel?: SafetyReportRiskLevel

  @Column({ nullable: true })
  resolutionCode?: string

  @Column({ nullable: true })
  resolutionNote?: string

  @Column({ nullable: true })
  assignedTo?: string

  @Column({ nullable: true })
  assignedAt?: Date

  @Column({ nullable: true })
  resolvedBy?: string

  @Column({ nullable: true })
  resolvedAt?: Date

  @Column({ nullable: true })
  isTargetHidden?: boolean

  @Column({ nullable: true })
  appealReason?: string

  @Column({ nullable: true })
  appealedAt?: Date

  @CreateDateColumn()
  createdAt!: Date

  @UpdateDateColumn()
  updatedAt!: Date
}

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

export type ListingReviewType =
  | 'stale'
  | 'duplicate_photo'
  | 'duplicate_location'
  | 'duplicate_phone'
  | 'similar_content'

export type ListingReviewStatus = 'pending' | 'confirmed' | 'dismissed'

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-RVC: dữ liệu nay nằm ở `ReviewCase{kind:'listing'}` (collection
 * `review_cases`). Giữ lại làm kiểu hình trả về và để migration 015 / rollback
 * tham chiếu collection cũ `listing_review_cases`; entity này KHÔNG còn nằm trong
 * `TypeOrmModule.forFeature`.
 */
export class ListingReviewCase {
  _id!: ObjectId

  apartmentId!: string

  type!: ListingReviewType

  confidence!: number

  relatedApartmentId!: string | null

  status!: ListingReviewStatus

  evidence!: string

  reviewedBy!: string | null

  reviewedAt!: Date | null

  createdAt!: Date

  updatedAt!: Date
}
