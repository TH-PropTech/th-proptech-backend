import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ObjectId,
  ObjectIdColumn,
  UpdateDateColumn,
} from 'typeorm'
import type { LegalProfile } from '../legal/legal-profile.resolver'

/**
 * G-LAY: `contract_templates` gom thêm `ContractLayoutProfile` (kind='layout').
 * Trạng thái layout có thêm 'archived'.
 */
export type ContractTemplateStatus = 'draft' | 'published' | 'archived'

/** Trường phân loại: 'template' = mẫu hợp đồng, 'layout' = bố cục (ContractLayoutProfile cũ). */
export type ContractTemplateEntityKind = 'template' | 'layout'

export type ContractTemplateClause = {
  id?: string
  number: number
  heading: string
  content?: string
  variableRefs?: string[]
  contentHash: string
  citationIds: string[]
  protected: boolean
}

export type ContractTemplateAddendum = {
  id: string
  title: string
  content: string
  enabled: boolean
}

export type ContractTemplateAnnexDefinition = {
  id: string
  title: string
  description?: string
  required: boolean
  citationIds?: string[]
}

export type ContractTemplateReviewStatus =
  | 'draft'
  | 'reviewed'
  | 'published'
  | 'needs-review'

/**
 * G-LAY: gom `ContractLayoutProfile` vào cùng collection, phân biệt bằng `kind`
 * (migration 025). Mọi truy vấn PHẢI lọc `kind` qua `ContractTemplateKindRepository`
 * (xem `utils/contract-template-kind.repository.ts`); template cũ thiếu `kind`
 * được coi là 'template'.
 *
 * Trường riêng của kind='layout' (tùy chọn): `profileKey`, `blocks`,
 * `supplementaryClauses`, `disclosures`; khi đó `templateKey` là khóa mẫu được
 * áp dụng (có thể null = layout chung theo `legalProfile`), và các trường
 * template bắt buộc (clauses, addenda, ...) không có. Phản hồi layout ánh xạ
 * về hình `ContractLayoutProfile` cũ (không có `kind`), xem `layout/contract-layout.mapper.ts`.
 *
 * Chỉ mục: UNIQUE `(templateKey, version)` (kind='template') và UNIQUE
 * `(profileKey, version)` (kind='layout') là partial index; TypeORM Mongo không
 * tạo được partial index nên do migration 025 tạo (và gỡ unique cũ
 * `(templateKey, version)`). Không khai báo lại cùng bộ khóa ở đây để tránh xung đột tên chỉ mục.
 */
@Entity('contract_templates')
@Index(['templateKey', 'status'])
@Index(['legalProfile', 'status', 'effectiveFrom'])
export class ContractTemplate {
  @ObjectIdColumn()
  _id!: ObjectId

  /** Mặc định 'template' cho dữ liệu cũ (migration 025 backfill). */
  @Column({ type: 'string', default: 'template' })
  kind!: ContractTemplateEntityKind

  /** kind='template': khóa mẫu. kind='layout': khóa mẫu áp dụng, có thể null. */
  @Column()
  templateKey!: string

  @Column()
  version!: number

  @Column({ type: 'string', default: 'draft' })
  status!: ContractTemplateStatus

  @Column()
  legalProfile!: LegalProfile

  // --- Trường riêng của kind='layout' (tùy chọn) ---

  /** Khóa layout (`profileKey` của ContractLayoutProfile cũ). */
  @Column({ nullable: true })
  profileKey?: string | null

  @Column('json', { nullable: true })
  blocks?: ContractLayoutBlock[]

  @Column('json', { nullable: true })
  supplementaryClauses?: ContractLayoutSupplementaryClause[]

  @Column('json', { nullable: true })
  disclosures?: ContractLayoutDisclosure[]

  // --- Trường riêng của kind='template' (bắt buộc với template) ---

  @Column('json')
  clauses!: ContractTemplateClause[]

  @Column({ default: 1 })
  schemaVersion!: number

  @Column({ nullable: true })
  effectiveFrom?: Date | null

  @Column({ default: false })
  referenceOnly!: boolean

  @Column({ type: 'string', default: 'draft' })
  reviewStatus!: ContractTemplateReviewStatus

  @Column({ nullable: true })
  reviewReference?: string | null

  /** Câu chữ mẫu cho mở lại căn khi biên bản trả nhà `recorded` sau chấm dứt (Điều 9). */
  @Column({ nullable: true })
  moveOutReleaseOnRecord?: boolean | null

  @Column('json', { nullable: true })
  annexDefinitions?: ContractTemplateAnnexDefinition[] | null

  @Column('json')
  allowedVariables!: string[]

  @Column('json')
  addenda!: ContractTemplateAddendum[]

  @Column('json')
  citationIds!: string[]

  @Column()
  contentHash!: string

  @Column({ default: 1 })
  draftRevision!: number

  @Column()
  createdBy!: string

  @Column({ nullable: true })
  updatedBy?: string | null

  @Column({ nullable: true })
  publishedBy?: string | null

  @Column({ nullable: true })
  publishedAt?: Date | null

  @CreateDateColumn()
  createdAt!: Date

  @UpdateDateColumn()
  updatedAt!: Date
}

export type ContractTemplateAuditAction =
  | 'draft-created'
  | 'draft-updated'
  | 'validated'
  | 'published'
  | 'legal-release-published'
  | 'protected-change-denied'

export type ContractLayoutBlock = {
  blockId: ContractLayoutBlockId
  order: number
  title: string
  visible: boolean
  fields?: ContractLayoutField[]
}

export type ContractLayoutSupplementaryClause = {
  id: string
  title: string
  content: string
  enabled: boolean
}

export type ContractLayoutDisclosure = {
  id: string
  title: string
  content: string
}

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-LAY: layout nằm trong `contract_templates` (kind='layout'), xem
 * `ContractTemplate` và `layout/contract-layout.mapper.ts`. Không còn đăng ký trong
 * `forFeature`; giữ class/collection cũ để migration 025 đọc và rollback.
 */
export class ContractLayoutProfile {
  _id!: ObjectId

  profileKey!: string

  version!: number

  status!: ContractLayoutStatus

  legalProfile!: LegalProfile

  templateKey?: string | null

  blocks!: ContractLayoutBlock[]

  supplementaryClauses!: ContractLayoutSupplementaryClause[]

  disclosures!: ContractLayoutDisclosure[]

  contentHash!: string

  draftRevision!: number

  createdBy!: string

  updatedBy?: string | null

  publishedBy?: string | null

  publishedAt?: Date | null

  createdAt!: Date

  updatedAt!: Date
}

export const CONTRACT_LAYOUT_BLOCK_IDS = [
  'HEADER',
  'PARTIES',
  'PROPERTY',
  'COMMERCIAL_TERMS',
  'PAYMENT_SCHEDULE',
  'DEPOSIT_TERMS',
  'FEES',
  'SETTLEMENT',
  'LEGAL_ARTICLES',
  'SUPPLEMENTARY_CLAUSES',
  'ANNEXES',
  'DISCLOSURES',
  'SIGNATURES',
  'LEDGER_EVIDENCE',
] as const

export type ContractLayoutBlockId = (typeof CONTRACT_LAYOUT_BLOCK_IDS)[number]

export type ContractLayoutStatus = 'draft' | 'published' | 'archived'

export const LAYOUT_FIELD_KEYS = [
  'PARTIES.tenantName',
  'PARTIES.tenantCccdMasked',
  'PARTIES.landlordName',
  'PARTIES.landlordCccdMasked',
  'PROPERTY.address',
  'PROPERTY.apartmentCode',
  'COMMERCIAL_TERMS.monthlyRent',
  'COMMERCIAL_TERMS.durationMonths',
  'COMMERCIAL_TERMS.startDate',
  'COMMERCIAL_TERMS.endDate',
  'PAYMENT_SCHEDULE.items',
  'DEPOSIT_TERMS.amount',
  'FEES.items',
  'SETTLEMENT.items',
] as const

export type ContractLayoutField = {
  fieldKey: LayoutFieldKey
  label: string
  visible: boolean
}

export type LayoutFieldKey = (typeof LAYOUT_FIELD_KEYS)[number]
