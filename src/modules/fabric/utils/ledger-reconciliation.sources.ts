import { ObjectId } from 'mongodb'
import type { Repository } from 'typeorm'
import type { Contract } from '../../contracts/schemas/contract.schema'
import type { DepositAgreement } from '../../contracts/schemas/deposit-agreement.schema'
import type { Payment } from '../../payments/schemas/payment.schema'
import type { MoveInSettlement } from '../../rental/schemas/move-in-settlement.schema'
import type { DepositSettlementStatement } from '../../rental/schemas/deposit-settlement-statement.schema'
import type { MoveOutHandover } from '../../rental/schemas/move-out-handover.schema'
import type { FabricGovernanceSnapshot } from '../schemas/fabric-governance-snapshot.schema'
import type { LedgerReconciliationScope } from '../schemas/ledger-reconciliation-run.schema'

/**
 * PROP-399 D7: nguồn "sự kiện nghiệp vụ kỳ vọng" cho đối soát. Mỗi nguồn đọc bản ghi nghiệp vụ
 * thật (MongoDB là source of truth), phân trang theo `_id`, và nói rõ có đọc trực tiếp được trên
 * ledger không. Không bao giờ quét world state.
 */
export type ExpectedEvent = {
  eventType: string
  aggregateType: string
  aggregateId: string
  contractId: string | null
  expectedHash: string | null
  projection: 'confirmed' | 'pending' | 'failed' | 'missing'
  /** Khóa đọc trên ledger khi khác `aggregateId` (hoàn cọc: `<statementId>-<refundId>`). */
  ledgerKey?: string
}

type SourcePage = { rows: ExpectedEvent[]; lastId: string | null }

export type ReconciliationSource = {
  eventType: string
  aggregateType: string
  /** Tiền tố khoá ledger dùng cho phát hiện orphan (allowlist của chaincode). */
  ledgerPrefix: string | null
  /** Có đọc trực tiếp bằng khoá không; null = chaincode chưa có hàm đọc (chỉ so outbox/projection). */
  ledgerRead: { action: string; hashField: string } | null
  /** Phiên bản manifest/bằng chứng kỳ vọng — thành phần của fingerprint. */
  evidenceVersion: number
  page(input: {
    scope: LedgerReconciliationScope
    afterId: string | null
    take: number
  }): Promise<{ rows: ExpectedEvent[]; lastId: string | null }>
  ownerExists(id: string): Promise<boolean>
}

export const RECONCILIATION_EVENT_TYPES = [
  'contract.activated',
  'deposit.paid',
  'payment.paid',
  'governance.published',
  'move-in.settled',
  'handover.completed',
  'deposit-statement.submitted',
  'deposit-refund.recorded',
  'move-out-handover.completed',
] as const

/** Trạng thái bảng khấu trừ mà `anchorStatement` đã chạy (mọi trạng thái sau `draft`). */
const SUBMITTED_STATEMENT_STATES = [
  'awaiting-tenant',
  'accepted',
  'disputed',
  'refund-recorded',
  'closed',
]

/** Khóa MOVEIN_/DEPREFUND_ của hoàn cọc: `<statementId 24 hex>-<refundId>`. */
const REFUND_KEY = /^([a-f0-9]{24})-(.+)$/

type Where = Record<string, unknown>
const asWhere = (where: Where): never => where as never
const LEDGER_STATES = ['pending', 'confirmed', 'failed']

function objectIds(ids: string[]): ObjectId[] {
  return ids.filter(id => ObjectId.isValid(id)).map(id => new ObjectId(id))
}

function projectionOf(
  value: string | null | undefined
): ExpectedEvent['projection'] {
  if (!value) return 'missing'
  if (value.startsWith('confirmed')) return 'confirmed'
  if (value === 'failed' || value === 'failed-terminal') return 'failed'
  return 'pending'
}

function pageClauses(
  scope: LedgerReconciliationScope,
  afterId: string | null,
  options: {
    dateField: string
    contractField: string | null
    extra: Where[]
  }
): Where {
  const clauses: Where[] = [...options.extra]
  if (afterId && ObjectId.isValid(afterId)) {
    clauses.push({ _id: { $gt: new ObjectId(afterId) } })
  }
  if (scope.from || scope.to) {
    clauses.push({
      [options.dateField]: {
        ...(scope.from ? { $gte: scope.from } : {}),
        ...(scope.to ? { $lte: scope.to } : {}),
      },
    })
  }
  if (scope.contractIds?.length && options.contractField) {
    clauses.push({
      [options.contractField]:
        options.contractField === '_id'
          ? { $in: objectIds(scope.contractIds) }
          : { $in: scope.contractIds },
    })
  }
  return { $and: clauses }
}

async function ownerById(
  repository: Repository<{ _id: ObjectId }>,
  id: string
): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false
  const row = await repository.findOne({
    where: asWhere({ _id: new ObjectId(id) }),
  })
  return Boolean(row)
}

/** Khóa hoàn cọc `<statementId>-<refundId>` có tồn tại trong bảng khấu trừ không. */
async function refundKeyExists(
  statements: Repository<DepositSettlementStatement>,
  key: string
): Promise<boolean> {
  const match = REFUND_KEY.exec(key)
  if (!match || !ObjectId.isValid(match[1]!)) return false
  const statement = await statements.findOne({
    where: asWhere({ _id: new ObjectId(match[1]) }),
  })
  return Boolean(statement?.refunds?.some(refund => refund.id === match[2]))
}

export function buildReconciliationSources(repos: {
  contracts: Repository<Contract>
  deposits: Repository<DepositAgreement>
  payments: Repository<Payment>
  settlements: Repository<MoveInSettlement>
  snapshots: Repository<FabricGovernanceSnapshot>
  statements: Repository<DepositSettlementStatement>
  moveOutHandovers: Repository<MoveOutHandover>
}): ReconciliationSource[] {
  return [
    {
      eventType: 'contract.activated',
      aggregateType: 'contract',
      ledgerPrefix: 'CONTRACT_',
      ledgerRead: { action: 'readContract', hashField: 'contractHash' },
      evidenceVersion: 2,
      async page({ scope, afterId, take }): Promise<SourcePage> {
        const rows = await repos.contracts.find({
          where: asWhere(
            pageClauses(scope, afterId, {
              dateField: 'createdAt',
              contractField: '_id',
              extra: [
                { contractHash: { $ne: null } },
                { ledgerStatus: { $in: LEDGER_STATES } },
              ],
            })
          ),
          order: { _id: 'ASC' },
          take,
        })
        return {
          rows: rows.map(row => ({
            eventType: 'contract.activated',
            aggregateType: 'contract',
            aggregateId: row._id.toHexString(),
            contractId: row._id.toHexString(),
            expectedHash: row.contractHash ?? null,
            projection: projectionOf(row.ledgerStatus),
          })),
          lastId: rows.at(-1)?._id.toHexString() ?? null,
        }
      },
      ownerExists: id => ownerById(repos.contracts, id),
    },
    {
      eventType: 'deposit.paid',
      aggregateType: 'deposit',
      ledgerPrefix: 'DEPOSIT_',
      ledgerRead: null,
      evidenceVersion: 1,
      async page({ scope, afterId, take }): Promise<SourcePage> {
        const rows = await repos.deposits.find({
          where: asWhere(
            pageClauses(scope, afterId, {
              dateField: 'createdAt',
              contractField: 'linkedLeaseContractId',
              extra: [
                { depositHash: { $ne: null } },
                { ledgerStatus: { $in: LEDGER_STATES } },
              ],
            })
          ),
          order: { _id: 'ASC' },
          take,
        })
        return {
          rows: rows.map(row => ({
            eventType: 'deposit.paid',
            aggregateType: 'deposit',
            aggregateId: row._id.toHexString(),
            contractId: row.linkedLeaseContractId ?? null,
            expectedHash: row.depositHash ?? null,
            projection: projectionOf(row.ledgerStatus),
          })),
          lastId: rows.at(-1)?._id.toHexString() ?? null,
        }
      },
      ownerExists: id => ownerById(repos.deposits, id),
    },
    {
      eventType: 'payment.paid',
      aggregateType: 'payment',
      ledgerPrefix: 'PAYMENT_',
      ledgerRead: null,
      evidenceVersion: 1,
      async page({ scope, afterId, take }): Promise<SourcePage> {
        const rows = await repos.payments.find({
          where: asWhere(
            pageClauses(scope, afterId, {
              dateField: 'paidAt',
              contractField: 'contractId',
              extra: [
                { status: 'paid' },
                { paymentHash: { $ne: null } },
                { ledgerStatus: { $in: LEDGER_STATES } },
              ],
            })
          ),
          order: { _id: 'ASC' },
          take,
        })
        return {
          rows: rows.map(row => ({
            eventType: 'payment.paid',
            aggregateType: 'payment',
            aggregateId: row._id.toHexString(),
            contractId: row.contractId ?? null,
            expectedHash: row.paymentHash ?? null,
            projection: projectionOf(row.ledgerStatus),
          })),
          lastId: rows.at(-1)?._id.toHexString() ?? null,
        }
      },
      ownerExists: id => ownerById(repos.payments, id),
    },
    {
      eventType: 'governance.published',
      aggregateType: 'governance-snapshot',
      ledgerPrefix: 'GOVERNANCE_',
      ledgerRead: {
        action: 'readGovernanceSnapshot',
        hashField: 'manifestHash',
      },
      evidenceVersion: 1,
      async page({ scope, afterId, take }): Promise<SourcePage> {
        // Snapshot không gắn với hợp đồng: phạm vi chỉ có contractIds thì không bao gồm.
        if (scope.contractIds?.length && !scope.from && !scope.to) {
          return { rows: [], lastId: null }
        }
        const rows = await repos.snapshots.find({
          where: asWhere(
            pageClauses(scope, afterId, {
              dateField: 'createdAt',
              contractField: null,
              extra: [{ status: 'published' }],
            })
          ),
          order: { _id: 'ASC' },
          take,
        })
        return {
          rows: rows.map(row => ({
            eventType: 'governance.published',
            aggregateType: 'governance-snapshot',
            aggregateId: row._id.toHexString(),
            contractId: null,
            expectedHash: row.manifestHash,
            projection: projectionOf(row.ledgerStatus),
          })),
          lastId: rows.at(-1)?._id.toHexString() ?? null,
        }
      },
      ownerExists: id => ownerById(repos.snapshots, id),
    },
    {
      eventType: 'move-in.settled',
      aggregateType: 'move-in-settlement',
      ledgerPrefix: 'MOVEIN_',
      ledgerRead: { action: 'readMoveInSettlement', hashField: 'manifestHash' },
      evidenceVersion: 1,
      async page({ scope, afterId, take }): Promise<SourcePage> {
        const rows = await repos.settlements.find({
          where: asWhere(
            pageClauses(scope, afterId, {
              dateField: 'createdAt',
              contractField: 'contractId',
              extra: [{ status: 'paid' }],
            })
          ),
          order: { _id: 'ASC' },
          take,
        })
        return {
          rows: rows.map(row => ({
            eventType: 'move-in.settled',
            aggregateType: 'move-in-settlement',
            aggregateId: row._id.toHexString(),
            contractId: row.contractId ?? null,
            expectedHash: row.settlementEvidence?.manifestHash ?? null,
            projection: projectionOf(row.settlementEvidence?.ledgerStatus),
          })),
          lastId: rows.at(-1)?._id.toHexString() ?? null,
        }
      },
      // Bản ghi cũ: bảng khấu trừ/hoàn cọc từng được neo dưới MOVEIN_ nên cũng được coi là có chủ.
      ownerExists: async id =>
        (await ownerById(repos.settlements, id)) ||
        (await ownerById(repos.statements, id)) ||
        (await refundKeyExists(repos.statements, id)),
    },
    {
      eventType: 'handover.completed',
      aggregateType: 'move-in-handover',
      ledgerPrefix: 'HANDOVER_',
      ledgerRead: { action: 'readHandover', hashField: 'handoverHash' },
      evidenceVersion: 1,
      async page({ scope, afterId, take }): Promise<SourcePage> {
        const rows = await repos.settlements.find({
          where: asWhere(
            pageClauses(scope, afterId, {
              dateField: 'createdAt',
              contractField: 'contractId',
              extra: [{ 'handover.completedAt': { $ne: null } }],
            })
          ),
          order: { _id: 'ASC' },
          take,
        })
        return {
          rows: rows.map(row => ({
            eventType: 'handover.completed',
            aggregateType: 'move-in-handover',
            aggregateId: row._id.toHexString(),
            contractId: row.contractId ?? null,
            // Chaincode lưu handoverHash (không phải manifestHash của bằng chứng).
            expectedHash: row.handover?.handoverHash ?? null,
            projection: projectionOf(row.handoverEvidence?.ledgerStatus),
          })),
          lastId: rows.at(-1)?._id.toHexString() ?? null,
        }
      },
      // Bản ghi cũ: biên bản trả nhà từng được neo dưới HANDOVER_.
      ownerExists: async id =>
        (await ownerById(repos.settlements, id)) ||
        (await ownerById(repos.moveOutHandovers, id)),
    },
    {
      eventType: 'deposit-statement.submitted',
      aggregateType: 'deposit-statement',
      ledgerPrefix: 'DEPSTMT_',
      ledgerRead: { action: 'readDepositStatement', hashField: 'manifestHash' },
      evidenceVersion: 1,
      async page({ scope, afterId, take }): Promise<SourcePage> {
        const rows = await repos.statements.find({
          where: asWhere(
            pageClauses(scope, afterId, {
              dateField: 'createdAt',
              contractField: 'contractId',
              extra: [
                { statementHash: { $ne: null } },
                { status: { $in: SUBMITTED_STATEMENT_STATES } },
              ],
            })
          ),
          order: { _id: 'ASC' },
          take,
        })
        return {
          rows: rows.map(row => ({
            eventType: 'deposit-statement.submitted',
            aggregateType: 'deposit-statement',
            aggregateId: row._id.toHexString(),
            contractId: row.contractId ?? null,
            expectedHash: row.evidence?.manifestHash ?? null,
            projection: projectionOf(row.evidence?.ledgerStatus),
          })),
          lastId: rows.at(-1)?._id.toHexString() ?? null,
        }
      },
      ownerExists: id => ownerById(repos.statements, id),
    },
    {
      eventType: 'deposit-refund.recorded',
      aggregateType: 'deposit-refund',
      ledgerPrefix: 'DEPREFUND_',
      ledgerRead: { action: 'readDepositRefund', hashField: 'manifestHash' },
      evidenceVersion: 1,
      async page({ scope, afterId, take }): Promise<SourcePage> {
        const statements = await repos.statements.find({
          where: asWhere(
            pageClauses(scope, afterId, {
              dateField: 'createdAt',
              contractField: 'contractId',
              extra: [{ 'refunds.0': { $exists: true } }],
            })
          ),
          order: { _id: 'ASC' },
          take,
        })
        // Phân trang theo bảng khấu trừ; mỗi hoàn cọc là một dòng riêng (eventType kèm refundId).
        return {
          rows: statements.flatMap(statement =>
            (statement.refunds ?? []).map(refund => ({
              eventType: `deposit-refund.${refund.id}`,
              aggregateType: 'deposit-refund',
              aggregateId: statement._id.toHexString(),
              contractId: statement.contractId ?? null,
              expectedHash: refund.evidence?.manifestHash ?? null,
              projection: projectionOf(refund.evidence?.ledgerStatus),
              ledgerKey: `${statement._id.toHexString()}-${refund.id}`,
            }))
          ),
          lastId: statements.at(-1)?._id.toHexString() ?? null,
        }
      },
      ownerExists: id => refundKeyExists(repos.statements, id),
    },
    {
      eventType: 'move-out-handover.completed',
      aggregateType: 'move-out-handover',
      ledgerPrefix: 'MOVEOUT_',
      ledgerRead: { action: 'readMoveOutHandover', hashField: 'handoverHash' },
      evidenceVersion: 1,
      async page({ scope, afterId, take }): Promise<SourcePage> {
        const rows = await repos.moveOutHandovers.find({
          where: asWhere(
            pageClauses(scope, afterId, {
              dateField: 'createdAt',
              contractField: 'contractId',
              extra: [{ completedAt: { $ne: null } }],
            })
          ),
          order: { _id: 'ASC' },
          take,
        })
        return {
          rows: rows.map(row => ({
            eventType: 'move-out-handover.completed',
            aggregateType: 'move-out-handover',
            aggregateId: row._id.toHexString(),
            contractId: row.contractId ?? null,
            // Chaincode lưu handoverHash (không phải manifestHash của bằng chứng).
            expectedHash: row.handoverHash ?? null,
            projection: projectionOf(row.evidence?.ledgerStatus),
          })),
          lastId: rows.at(-1)?._id.toHexString() ?? null,
        }
      },
      ownerExists: id => ownerById(repos.moveOutHandovers, id),
    },
  ]
}
