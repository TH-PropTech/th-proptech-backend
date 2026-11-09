import type { ObjectId } from 'typeorm'

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-LOG: gộp vào `ActivityLog` (collection `activity_logs`, `kind: 'recommendation'`).
 * Giữ lại để đọc collection cũ và migration 023. Không đăng ký forFeature, không ghi mới.
 */
export class RecommendationHistory {
  _id!: ObjectId

  userAge!: number

  userIncome!: number

  preferredDistrict!: string

  preferredBedrooms!: number

  requiresGym!: number // 0 | 1

  requiresParking!: number // 0 | 1

  rentedApartmentId!: string

  satisfactionScore?: number

  createdAt!: Date
}
