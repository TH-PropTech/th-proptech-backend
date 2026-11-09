import type { ObjectId } from 'typeorm'

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-DOC: dữ liệu nay nằm ở `ContractDocument{kind:'canonical'}`
 * (collection `contract_documents`). Giữ lại làm kiểu hình trả về và để
 * migration 011 / rollback tham chiếu collection cũ `contract_artifacts`; entity
 * này KHÔNG còn nằm trong `TypeOrmModule.forFeature`.
 */
export class ContractArtifact {
  _id!: ObjectId

  contractId!: string

  revision!: number

  templateRef!: {
    key: string
    version: number
    contentHash: string
  }

  legalProfile!: string

  gridFsFileId!: ObjectId

  artifactHash!: string

  canonicalContentHash?: string | null

  rendererVersion?: string | null

  sourceSchemaVersion?: number | null

  amendmentId?: string | null

  byteLength!: number

  contentType!: 'application/pdf'

  lockedAt?: Date | null

  createdAt!: Date
}
