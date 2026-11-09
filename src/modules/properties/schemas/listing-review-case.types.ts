import type { ObjectId } from 'typeorm'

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
