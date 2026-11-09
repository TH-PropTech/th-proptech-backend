import type { ObjectId } from 'typeorm'

export type AlertTriggerType =
  | 'new_listing'
  | 'price_change'
  | 'status_change'
  | 'expiring_soon'

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-SAV: đã hợp nhất vào `SavedSearchRecord` (kind 'alert', collection
 * `user_searches`); giữ lại để đọc collection cũ và migration 016. Không đăng ký
 * forFeature, không ghi mới. `AlertTriggerType` vẫn dùng chung.
 */
export class SearchAlert {
  _id!: ObjectId

  savedSearchId!: string

  userId!: string

  apartmentId!: string

  apartmentTitle!: string

  triggerType!: AlertTriggerType

  matchReason!: string

  previousValue?: string

  newValue?: string

  isRead!: boolean

  isDismissed!: boolean

  deduplicationKey!: string

  createdAt!: Date
}
