import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ObjectId,
  ObjectIdColumn,
  UpdateDateColumn,
} from 'typeorm'
import { RBAC_ACTIONS, RBAC_SUBJECTS } from '../rbac.constants'

/** Tên chỉ mục duy nhất, trùng tên mà migration 019 (chiều ngược) tạo để không sinh chỉ mục thứ hai. */
export const PERMISSION_UNIQUE_INDEX_NAME = 'roleId_1_action_1_subject_1'

/**
 * Quyền của một role: (action, subject) được phép hoặc bị từ chối. Mỗi role có tối đa một bản ghi
 * cho mỗi cặp (action, subject) (chỉ mục duy nhất). `roleId` là chuỗi `_id` của role, khớp dữ liệu
 * do migration 019 (chiều ngược) sao về.
 */
@Entity('permissions')
@Index(PERMISSION_UNIQUE_INDEX_NAME, ['roleId', 'action', 'subject'], {
  unique: true,
})
export class Permission {
  @ObjectIdColumn() _id!: ObjectId
  @Column() roleId!: string
  @Column() action!: string
  @Column() subject!: string
  @Column({ default: true }) allowed!: boolean
  @CreateDateColumn() createdAt!: Date
  @UpdateDateColumn() updatedAt!: Date
}

/** Hình trả về của `GET/PUT /rbac/roles/:id/permissions`. */
export interface RolePermissionView {
  _id: ObjectId
  roleId: string
  action: string
  subject: string
  allowed: boolean
  createdAt: Date
  updatedAt: Date
}

/** Trần số quyền của một role: mỗi (action, subject) tối đa một lần. */
export const MAX_ROLE_PERMISSIONS = RBAC_ACTIONS.length * RBAC_SUBJECTS.length

/** Vai trò lưu DB (tenant | landlord | staff | admin + role tự tạo). Quyền nằm ở collection `permissions`. */
@Entity('roles')
@Index(['name'], { unique: true })
export class Role {
  @ObjectIdColumn() _id!: ObjectId
  @Column() name!: string
  @Column({ default: '' }) description!: string
  @Column({ default: true }) isActive!: boolean
  /** Role mặc định do seed tạo ra: không được xóa hoặc đổi tên */
  @Column({ default: false }) isSystem!: boolean
  /** Tên hiển thị (vai trò tùy chỉnh). Vai trò mặc định dùng tên giao diện cố định. */
  @Column({ type: 'string', nullable: true }) label?: string | null
  /**
   * Chỉ có ở vai trò tùy chỉnh: vai trò gốc (tenant | landlord | staff) quyết định route dùng được
   * và danh sách thao tác bật/tắt được. Người dùng được gán vai trò này phải có đúng vai trò gốc.
   */
  @Column({ type: 'string', nullable: true }) baseRole?: string | null
  @CreateDateColumn() createdAt!: Date
  @UpdateDateColumn() updatedAt!: Date
}

/** Hình trả về của `GET /rbac/roles*`. */
export type RoleView = Role
