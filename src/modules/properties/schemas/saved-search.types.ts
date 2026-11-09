import type { ObjectId } from 'typeorm'

export type AlertFrequency = 'instant' | 'daily' | 'weekly'

export interface SavedSearchFilters {
  city?: string
  district?: string
  ward?: string
  minPrice?: number
  maxPrice?: number
  minArea?: number
  maxArea?: number
  bedrooms?: number
  bathrooms?: number
  amenities?: string[]
  furniture?: string
  moveInTime?: string
  petFriendly?: boolean
  category?: string
}

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-SAV: đã hợp nhất vào `SavedSearchRecord` (kind 'search', collection
 * `user_searches`); giữ lại để đọc collection cũ và migration 016. Không đăng ký
 * forFeature, không ghi mới. `SavedSearchFilters` và `AlertFrequency` vẫn dùng chung.
 */
export class SavedSearch {
  _id!: ObjectId

  userId!: string

  name!: string

  filters!: SavedSearchFilters

  alertEnabled!: boolean

  alertFrequency!: AlertFrequency

  lastAlertSentAt?: Date

  matchCount!: number

  createdAt!: Date

  updatedAt!: Date
}
