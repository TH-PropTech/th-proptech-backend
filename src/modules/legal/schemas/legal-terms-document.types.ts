import type { ObjectId } from 'typeorm'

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
