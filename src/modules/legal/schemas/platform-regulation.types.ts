import type { ObjectId } from 'typeorm'
import type {
  PropertyScope,
  RegulationCategory,
  RegulationChecklistItem,
  RegulationSeverity,
} from '../utils/legal-sources.types'

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-LEG: dữ liệu nay nằm ở `LegalDocument{kind:'regulation'}`
 * (collection `legal_documents`). Giữ lại làm kiểu hình và để migration 020 /
 * rollback tham chiếu collection cũ `platform_regulations`; entity này KHÔNG còn
 * nằm trong `TypeOrmModule.forFeature`.
 *
 * Quy định nền tảng do Admin quản trị, có thể liên kết tới một nguồn pháp lý
 */
export class PlatformRegulation {
  _id!: ObjectId

  code!: string

  title!: string

  summary!: string

  category!: RegulationCategory

  severity!: RegulationSeverity

  scope!: PropertyScope[]

  /** `key` của LegalSource được tham chiếu */
  linkedSourceKey?: string | null

  checklistItems!: RegulationChecklistItem[]

  order!: number

  isActive!: boolean

  isDefault!: boolean

  updatedBy?: string

  createdAt!: Date

  updatedAt!: Date
}
