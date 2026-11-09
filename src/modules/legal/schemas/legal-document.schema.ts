import {
  Column,
  CreateDateColumn,
  Entity,
  ObjectId,
  ObjectIdColumn,
  UpdateDateColumn,
} from 'typeorm'
import type {
  DossierItem,
  ExecutionStep,
  LegalGround,
  LegalSourceIcon,
  LegalSourceKind,
  PropertyScope,
  RegulationCategory,
  RegulationChecklistItem,
  RegulationSeverity,
} from '../utils/legal-sources.types'
import type {
  LegalDocCategory,
  LegalDocStatus,
} from '../utils/legal-knowledge.types'

/**
 * G-LEG: hợp nhất `LegalKnowledgeDoc` (kind='knowledge'), `LegalSource`
 * (kind='source'), `PlatformRegulation` (kind='regulation') và
 * `LegalTermsDocument` (kind='terms') vào MỘT collection `legal_documents`,
 * GIỮ `_id` cũ của từng bản ghi (migration 020).
 *
 * Mọi truy vấn PHẢI lọc `kind` (thường qua `LegalDocumentScope`). Vì
 * `LegalSource.kind` đã là loại nguồn (LegalSourceKind), phân loại đó lưu ở
 * `docKind`; response vẫn trả `kind` cũ (xem `legal-document.mapper.ts`).
 *
 * Trường trùng tên giữa các loại dùng chung một cột: `category` (Doc và
 * Regulation dùng bộ giá trị khác nhau), `status`, `key` (Source và Terms),
 * `summary`, `updatedBy`, `createdBy`, `isActive`, `order`; ý nghĩa theo `kind`.
 *
 * Khóa duy nhất theo loại (không tạo được bằng decorator, do migration 020 tạo
 * bằng partial index): `key` UNIQUE khi `kind='source'`; `code` UNIQUE khi
 * `kind='regulation'`. Terms: `(key, version)` UNIQUE khi `kind='terms'` và
 * `status='published'` (migration 032); bản nháp và bản đã lưu trữ không bị ràng buộc.
 */
export const LEGAL_DOCUMENTS_COLLECTION = 'legal_documents'

export type LegalDocumentKind = 'knowledge' | 'source' | 'terms' | 'regulation'

export const LEGAL_DOCUMENT_INDEXES: ReadonlyArray<{
  name: string
  keys: Record<string, 1 | -1>
  options: Record<string, unknown>
}> = [
  {
    name: 'legal_documents_kind_created_at',
    keys: { kind: 1, createdAt: -1 },
    options: {},
  },
  {
    name: 'legal_documents_kind_status_created_at',
    keys: { kind: 1, status: 1, createdAt: -1 },
    options: {},
  },
  {
    name: 'legal_documents_kind_key',
    keys: { kind: 1, key: 1 },
    options: {},
  },
  {
    name: 'legal_documents_kind_order',
    keys: { kind: 1, order: 1 },
    options: {},
  },
  {
    name: 'legal_documents_kind_linked_source_key',
    keys: { kind: 1, linkedSourceKey: 1 },
    options: {},
  },
  {
    name: 'legal_documents_terms_key_status_version',
    keys: { kind: 1, key: 1, status: 1, version: 1 },
    options: {},
  },
  {
    name: 'legal_documents_source_key_unique',
    keys: { key: 1 },
    options: { unique: true, partialFilterExpression: { kind: 'source' } },
  },
  {
    name: 'legal_documents_regulation_code_unique',
    keys: { code: 1 },
    options: { unique: true, partialFilterExpression: { kind: 'regulation' } },
  },
  {
    name: 'legal_documents_terms_key_version_published_unique',
    keys: { key: 1, version: 1 },
    options: {
      unique: true,
      partialFilterExpression: { kind: 'terms', status: 'published' },
    },
  },
]

@Entity(LEGAL_DOCUMENTS_COLLECTION)
export class LegalDocument {
  @ObjectIdColumn()
  _id!: ObjectId

  /** Phân loại bản ghi; mọi truy vấn bắt buộc lọc theo kind. */
  @Column({ type: 'string' })
  kind!: LegalDocumentKind

  @Column()
  title!: string

  // --- kind='knowledge' ---

  @Column({ nullable: true })
  category?: LegalDocCategory | RegulationCategory | undefined

  @Column({ nullable: true })
  docNumber?: string | undefined

  @Column({ nullable: true })
  issuer?: string | undefined

  @Column({ nullable: true })
  sourceUrl?: string | undefined

  @Column('array', { default: [] })
  keywords?: string[] | undefined

  @Column({ nullable: true })
  content?: string | undefined

  @Column({ nullable: true })
  contentSource?: 'link' | 'manual' | undefined

  @Column({ nullable: true })
  fetchedAt?: Date | undefined

  @Column({ nullable: true })
  effectiveDate?: Date | undefined

  /** From this moment the text no longer applies (repealed / replaced): it leaves the search index. */
  @Column({ nullable: true })
  expiryDate?: Date | undefined

  @Column({ type: 'string', default: 'draft' })
  status!: LegalDocStatus

  @Column({ default: 0 })
  chunkCount?: number | undefined

  // --- kind='source' ---

  /** LegalSourceKind (thủ tục / văn bản pháp luật); tên `kind` cũ của LegalSource. */
  @Column({ nullable: true })
  docKind?: LegalSourceKind | undefined

  /** Định danh ổn định của nguồn (kind='source') hoặc khóa liên kết của Terms (kind='terms'). */
  @Column({ nullable: true })
  key?: string | undefined

  @Column({ nullable: true })
  code?: string | undefined

  @Column({ nullable: true })
  subtitle?: string | undefined

  @Column({ nullable: true })
  agency?: string | undefined

  @Column({ nullable: true })
  duration?: string | undefined

  @Column({ nullable: true })
  fee?: string | undefined

  @Column({ nullable: true })
  externalUrl?: string | undefined

  @Column({ nullable: true })
  icon?: LegalSourceIcon | undefined

  @Column({ nullable: true })
  description?: string | undefined

  @Column({ nullable: true })
  dossierItems?: DossierItem[] | undefined

  @Column({ nullable: true })
  steps?: ExecutionStep[] | undefined

  @Column({ nullable: true })
  legalGrounds?: LegalGround[] | undefined

  @Column({ nullable: true })
  notes?: string[] | undefined

  @Column({ default: false })
  showInContractPanel?: boolean | undefined

  // --- kind='regulation' ---

  @Column({ nullable: true })
  severity?: RegulationSeverity | undefined

  @Column({ nullable: true })
  scope?: PropertyScope[] | undefined

  /** `key` của LegalSource được quy định tham chiếu. */
  @Column({ nullable: true })
  linkedSourceKey?: string | null | undefined

  @Column({ nullable: true })
  checklistItems?: RegulationChecklistItem[] | undefined

  @Column({ default: false })
  isDefault?: boolean | undefined

  // --- chung source / regulation ---

  @Column({ nullable: true })
  order?: number | undefined

  @Column({ default: true })
  isActive?: boolean | undefined

  // --- kind='terms' ---

  @Column({ nullable: true })
  version?: number | undefined

  @Column({ nullable: true })
  summary?: string | undefined

  @Column('json', { nullable: true })
  sections?: LegalTermsSection[] | undefined

  @Column({ nullable: true })
  contentHash?: string | undefined

  @Column({ default: 1 })
  draftRevision?: number | undefined

  /** Bản nháp: trạng thái duyệt hai bước (vắng mặt = 'editing'). */
  @Column({ nullable: true })
  reviewStatus?: LegalTermsReviewStatus | undefined

  @Column({ nullable: true })
  submittedBy?: string | undefined

  @Column({ nullable: true })
  submittedAt?: Date | undefined

  @Column({ nullable: true })
  reviewedBy?: string | undefined

  @Column({ nullable: true })
  reviewedAt?: Date | undefined

  @Column({ nullable: true })
  reviewNote?: string | undefined

  /** Bản đã công bố: thời điểm có hiệu lực; vắng mặt/null = hiệu lực từ publishedAt. */
  @Column({ nullable: true })
  effectiveFrom?: Date | null | undefined

  // --- chung ---

  @Column({ nullable: true })
  createdBy?: string | undefined

  @Column({ nullable: true })
  updatedBy?: string | undefined

  @Column({ nullable: true })
  publishedBy?: string | undefined

  @Column({ nullable: true })
  publishedAt?: Date | undefined

  @CreateDateColumn()
  createdAt!: Date

  @UpdateDateColumn()
  updatedAt!: Date
}

/** Bản ghi kind='knowledge' với các trường đã chắc chắn có (hình `LegalKnowledgeDoc`). */
export type KnowledgeLegalDocument = LegalDocument &
  Pick<
    LegalKnowledgeDoc,
    | 'title'
    | 'category'
    | 'docNumber'
    | 'issuer'
    | 'sourceUrl'
    | 'keywords'
    | 'content'
    | 'summary'
    | 'contentSource'
    | 'fetchedAt'
    | 'effectiveDate'
    | 'expiryDate'
    | 'status'
    | 'chunkCount'
    | 'createdBy'
  > & { kind: 'knowledge' }

/** Bản ghi kind='source' (hình `LegalSource`; `kind` cũ nằm ở `docKind`). */
export type SourceLegalDocument = LegalDocument &
  Pick<
    LegalSource,
    | 'key'
    | 'code'
    | 'title'
    | 'subtitle'
    | 'agency'
    | 'duration'
    | 'fee'
    | 'externalUrl'
    | 'icon'
    | 'description'
    | 'dossierItems'
    | 'steps'
    | 'legalGrounds'
    | 'notes'
    | 'showInContractPanel'
    | 'order'
    | 'isActive'
    | 'updatedBy'
  > & { kind: 'source'; docKind: LegalSourceKind }

/** Bản ghi kind='regulation' (hình `PlatformRegulation`). */
export type RegulationLegalDocument = LegalDocument &
  Pick<
    PlatformRegulation,
    | 'code'
    | 'title'
    | 'summary'
    | 'category'
    | 'severity'
    | 'scope'
    | 'linkedSourceKey'
    | 'checklistItems'
    | 'order'
    | 'isActive'
    | 'isDefault'
    | 'updatedBy'
  > & { kind: 'regulation' }

/** Bản ghi kind='terms' (hình `LegalTermsDocument`). */
export type TermsLegalDocument = LegalDocument &
  Pick<
    LegalTermsDocument,
    | 'key'
    | 'version'
    | 'title'
    | 'summary'
    | 'sections'
    | 'contentHash'
    | 'status'
    | 'draftRevision'
    | 'createdBy'
    | 'updatedBy'
    | 'publishedBy'
    | 'publishedAt'
  > & { kind: 'terms' }

/** Hình bản ghi văn bản pháp lý (kind='knowledge'), nay nằm trong `legal_documents`. */
interface LegalKnowledgeDoc {
  _id: ObjectId

  title: string

  category: LegalDocCategory

  /** Số hiệu văn bản, e.g. "27/2023/QH15". */
  docNumber?: string | undefined

  /** Cơ quan ban hành. */
  issuer?: string | undefined

  sourceUrl?: string | undefined

  keywords: string[]

  /** Distilled (or manually pasted) knowledge text, Markdown-like with Chương/Mục/Điều headings. */
  content: string

  summary?: string | undefined

  contentSource: 'link' | 'manual'

  /** When the source page was downloaded (contentSource = link). */
  fetchedAt?: Date | undefined

  effectiveDate?: Date | undefined

  expiryDate?: Date | undefined

  status: LegalDocStatus

  chunkCount: number

  createdBy?: string | undefined

  createdAt: Date

  updatedAt: Date
}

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

/** Trạng thái duyệt bản nháp điều khoản; vắng mặt = 'editing'. */
export type LegalTermsReviewStatus = 'editing' | 'in_review' | 'approved'

export interface LegalTermsSection {
  id: string
  heading: string
  body: string
  order: number
  /** `key` của các bản ghi Nguồn pháp lý (kind='source') làm căn cứ cho điều khoản này. */
  sourceKeys?: string[]
}

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-LEG: dữ liệu nay nằm ở `LegalDocument{kind:'terms'}`
 * (collection `legal_documents`). Giữ lại làm kiểu hình và để migration 020 /
 * rollback tham chiếu collection cũ `legal_terms_documents`; entity này KHÔNG còn
 * nằm trong `TypeOrmModule.forFeature`.
 */
export class LegalTermsDocument {
  _id!: ObjectId

  key!: string

  version!: number

  title!: string

  summary!: string

  sections!: LegalTermsSection[]

  contentHash!: string

  status!: 'draft' | 'published'

  draftRevision!: number

  createdBy?: string

  updatedBy?: string

  publishedBy?: string

  publishedAt?: Date

  createdAt!: Date

  updatedAt!: Date
}
