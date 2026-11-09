import type { ObjectId } from 'typeorm'
import type {
  DossierItem,
  ExecutionStep,
  LegalGround,
  LegalSourceIcon,
  LegalSourceKind,
} from '../utils/legal-sources.types'

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-LEG: dữ liệu nay nằm ở `LegalDocument{kind:'source'}`
 * (collection `legal_documents`, `kind` cũ nằm ở `docKind`). Giữ lại làm kiểu hình
 * và để migration 020 / rollback tham chiếu collection cũ `legal_sources`; entity
 * này KHÔNG còn nằm trong `TypeOrmModule.forFeature`.
 *
 * Nguồn pháp lý / thủ tục Dịch vụ công hiển thị trên contract workspace
 * và được Admin quản trị.
 */
export class LegalSource {
  _id!: ObjectId

  /** Định danh ổn định, bất biến sau khi tạo (vd `1.004194`, `housing-law-2023`) */
  key!: string

  kind!: LegalSourceKind

  code!: string

  title!: string

  subtitle!: string

  agency!: string

  duration!: string

  fee!: string

  externalUrl!: string

  icon!: LegalSourceIcon

  description!: string

  dossierItems!: DossierItem[]

  steps!: ExecutionStep[]

  legalGrounds!: LegalGround[]

  notes!: string[]

  showInContractPanel!: boolean

  order!: number

  isActive!: boolean

  updatedBy?: string

  createdAt!: Date

  updatedAt!: Date
}
