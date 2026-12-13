import {
  Entity,
  ObjectIdColumn,
  ObjectId,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm'
import type { LedgerEvidenceRef } from '../../rental/schemas/move-in-settlement.schema'
import type {
  TerminationGroundCode,
  TerminationPartyRole,
} from '../legal/termination-grounds'

export type TerminationMode = 'agreement' | 'unilateral'

export type TerminationRequestStatus =
  | 'pending-counterparty'
  | 'accepted'
  | 'rejected'
  | 'cancelled'
  | 'delivered'
  | 'effective'

export const CONTRACT_TERMINATION_OPEN_STATUSES: ReadonlySet<TerminationRequestStatus> =
  new Set(['pending-counterparty', 'accepted', 'delivered'])

export type TerminationResponseKind =
  | 'accepted'
  | 'rejected'
  | 'acknowledged'
  | 'objection'

export interface TerminationResponse {
  kind: TerminationResponseKind
  note?: string | null
  at: Date
  signatureHash?: string | null
}

export interface TerminationInitiatorSignature {
  signerId: string
  role: TerminationPartyRole
  signedAt: Date
  /** documentHash của thông báo/đề nghị tại thời điểm ký */
  documentHash: string
}

@Entity('contract_termination_requests')
@Index(['contractId'])
@Index(['contractId', 'idempotencyKey'], { unique: true })
export class ContractTerminationRequest {
  @ObjectIdColumn()
  _id!: ObjectId

  @Column()
  contractId!: string

  @Column({ type: 'string' })
  mode!: TerminationMode

  @Column({ type: 'string' })
  initiatorRole!: TerminationPartyRole

  @Column()
  initiatorId!: string

  @Column()
  counterpartyId!: string

  @Column({ type: 'string' })
  groundCode!: TerminationGroundCode

  @Column()
  reason!: string

  @Column({ type: 'json', nullable: true })
  attachments?: string[] | null

  @Column()
  effectiveDate!: Date

  @Column({ nullable: true })
  noticeDaysApplied?: number | null

  @Column({ type: 'string' })
  status!: TerminationRequestStatus

  @Column({ nullable: true })
  deliveredAt?: Date | null

  @Column({ type: 'json', nullable: true })
  response?: TerminationResponse | null

  @Column()
  idempotencyKey!: string

  /** sha256 PDF thông báo/đề nghị lúc gửi (giữ nguyên, không bị ghi đè khi bên kia đồng ý) */
  @Column()
  documentHash!: string

  @Column({ type: 'json', nullable: true })
  initiatorSignature?: TerminationInitiatorSignature | null

  /** sha256 PDF biên bản thỏa thuận sau khi bên kia ký đồng ý (chỉ mode agreement) */
  @Column({ nullable: true })
  agreementDocumentHash?: string | null

  @Column({ type: 'json', nullable: true })
  evidence?: LedgerEvidenceRef | null

  /** Đã báo hai bên quá hạn trả nhà (chỉ một lần). */
  @Column({ nullable: true })
  moveOutOverdueNotifiedAt?: Date | null

  @CreateDateColumn()
  createdAt!: Date

  @UpdateDateColumn()
  updatedAt!: Date
}
