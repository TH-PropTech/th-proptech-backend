import type { ObjectId } from 'typeorm'
import type { ConfigAudit } from '../../activity-log/schemas/activity-log.schema'

/** Hình JSON cũ của audit luồng thuê (không lộ `scope`/`key`). */
type FlowAuditAction =
  | 'DRAFT_SAVED'
  | 'PROFILE_PUBLISHED'
  | 'PROFILE_RESTORED'
  | 'ASSIGNMENT_ACTIVATED'
  | 'ASSIGNMENT_SUPERSEDED'
  | 'CONTRACT_RECONCILED'
  | 'EXECUTION_POLICY_DRAFT_SAVED'
  | 'EXECUTION_POLICY_PUBLISHED'
  | 'EXECUTION_POLICY_ARCHIVED'

export type RentalFlowAuditView = {
  _id: ObjectId
  action: FlowAuditAction
  actorId: string
  targetType: 'profile' | 'assignment' | 'contract' | 'execution-policy'
  targetId: string
  version?: number | null
  details?: Record<string, unknown> | null
  createdAt: Date
}

/** Ánh xạ ConfigAudit(scope = rental-flow) về DTO cũ. */
export function toRentalFlowAuditView(row: ConfigAudit): RentalFlowAuditView {
  return {
    _id: row._id,
    action: row.action as FlowAuditAction,
    actorId: row.actorId,
    targetType: row.targetType as RentalFlowAuditView['targetType'],
    targetId: row.key,
    ...(row.version !== undefined ? { version: row.version } : {}),
    ...(row.details !== undefined ? { details: row.details } : {}),
    createdAt: row.createdAt,
  }
}
