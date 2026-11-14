import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ObjectId,
  ObjectIdColumn,
  UpdateDateColumn,
} from 'typeorm'

export const LISTING_EDIT_REQUEST_STATUSES = [
  'open',
  'done',
  'declined',
] as const
export type ListingEditRequestStatus =
  (typeof LISTING_EDIT_REQUEST_STATUSES)[number]

/**
 * Yêu cầu chỉnh sửa tin đang hiển thị: chủ nhà không sửa trực tiếp, chỉ mô tả điều cần đổi,
 * nhân viên sửa tin rồi đóng yêu cầu.
 */
@Entity('listing_edit_requests')
@Index(['status', 'createdAt'])
@Index(['landlordId', 'createdAt'])
@Index(['apartmentId', 'status'])
export class ListingEditRequest {
  @ObjectIdColumn() _id!: ObjectId
  @Column() apartmentId!: string
  /** Bản sao tiêu đề tin lúc gửi, để nhân viên đọc hàng đợi không cần tra thêm. */
  @Column() apartmentTitle!: string
  /** Bản sao `Apartment.landlordId` lúc gửi. */
  @Column() landlordId!: string
  @Column() note!: string
  @Column({ type: 'string' }) status!: ListingEditRequestStatus
  @Column({ type: 'string', nullable: true }) resolvedBy!: string | null
  @Column({ type: 'string', nullable: true }) staffNote!: string | null
  @Column({ type: 'date', nullable: true }) resolvedAt!: Date | null
  @CreateDateColumn() createdAt!: Date
  @UpdateDateColumn() updatedAt!: Date
}
