import type { ObjectId } from 'typeorm'
import type {
  ContractCommercialDraft,
  ContractSignature,
} from './contract.schema'

export type ContractAmendmentStatus =
  | 'draft'
  | 'in-review'
  | 'locked'
  | 'pending-signature'
  | 'effective'
  | 'rejected'
  | 'cancelled'
  | 'superseded'

export type ContractAmendmentChange = {
  field: keyof ContractCommercialDraft
  before: unknown
  after: unknown
}

/**
 * Phần tử phụ lục nhúng trong `Contract.amendments[]` (G-AMD): như `ContractAmendment`
 * nhưng không có `contractId` (hợp đồng cha mang khóa). `_id` được giữ nguyên.
 */
export type EmbeddedContractAmendment = Omit<ContractAmendment, 'contractId'>

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-AMD: phụ lục đã nhúng vào `Contract.amendments[]`. Entity này không
 * còn được nạp (bỏ khỏi `forFeature`) và không còn ghi; giữ lại để đọc kiểu và để
 * migration `027-contract-amendments-embed` đọc collection cũ `contract_amendments`.
 * Không dùng cho truy vấn mới: dùng `ContractAmendmentStore`.
 */
export class ContractAmendment {
  _id!: ObjectId

  contractId!: string

  sequence!: number

  status!: ContractAmendmentStatus

  revision!: number

  changes!: ContractAmendmentChange[]

  beforeSnapshot!: ContractCommercialDraft

  afterSnapshot!: ContractCommercialDraft

  effectiveFrom!: Date

  predecessorId?: string | null

  contentHash?: string | null

  artifactHash?: string | null

  artifactId?: string | null

  artifactRef?: {
    artifactId: string
    revision: number
    artifactHash: string
    canonicalContentHash: string
    rendererVersion: string
    sourceSchemaVersion: number
    byteLength: number
    contentType: 'application/pdf'
    lockedAt: Date
  } | null

  idempotencyKey?: string | null

  lockedAt?: Date | null

  projectionAppliedAt?: Date | null

  rejectedAt?: Date | null

  cancelledAt?: Date | null

  tenantSignature?: ContractSignature | null

  landlordSignature?: ContractSignature | null

  ledgerStatus?: 'not-requested' | 'pending' | 'confirmed' | 'failed'

  ledgerTxHash?: string | null

  createdBy!: string

  createdAt!: Date

  updatedAt!: Date
}
