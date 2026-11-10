import { Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { ObjectId } from 'mongodb'
import { MongoRepository } from 'typeorm'
import { Permission, Role } from '../schemas/role.schema'

/** Quyền của một role dưới dạng đọc được: bản ghi `permissions` hoặc phần tử nhúng cũ (chưa chuyển). */
export type PermissionRow = Omit<Permission, 'roleId'>

/** Quyền đầu vào: danh sách mặc định, DTO của admin hoặc quyền đang có của vai trò gốc. */
export type PermissionDraft = {
  action: string
  subject: string
  allowed: boolean
}

const PERMISSION_ORDER = { subject: 'ASC', action: 'ASC' } as const

/** Khử trùng (action, subject), giữ vị trí lần đầu và giá trị lần cuối. */
export function uniqueByKey<T extends { action: string; subject: string }>(
  list: readonly T[]
): Map<string, T> {
  const unique = new Map<string, T>()
  for (const p of list) unique.set(`${p.action}:${p.subject}`, p)
  return unique
}

/**
 * Đọc và ghi quyền của role trong collection `permissions`. Không biết gì về vai trò, chính sách hay
 * cache: `RbacService` lo phần đó.
 */
@Injectable()
export class RolePermissionStore {
  private readonly logger = new Logger(RolePermissionStore.name)

  constructor(
    @InjectRepository(Permission)
    private readonly permissions: MongoRepository<Permission>,
    @InjectRepository(Role)
    private readonly roles: MongoRepository<Role>
  ) {}

  /** Thêm quyền mới cho một role (khử trùng, `_id` mới). Dùng khi role vừa được tạo. */
  async insert(
    roleId: string,
    list: readonly PermissionDraft[]
  ): Promise<void> {
    const now = new Date()
    const rows = [...uniqueByKey(list).values()].map(p => ({
      _id: new ObjectId(),
      roleId,
      action: p.action,
      subject: p.subject,
      allowed: p.allowed,
      createdAt: now,
      updatedAt: now,
    }))
    if (rows.length > 0) await this.permissions.insertMany(rows)
  }

  /** Ghi quyền: upsert theo khóa duy nhất, giữ `_id` và `createdAt` của quyền đã có. */
  async upsert(
    roleId: string,
    next: readonly PermissionDraft[]
  ): Promise<void> {
    if (next.length === 0) return
    const now = new Date()
    await this.permissions.bulkWrite(
      next.map(p => ({
        updateOne: {
          filter: { roleId, action: p.action, subject: p.subject },
          update: {
            $set: { allowed: p.allowed, updatedAt: now },
            $setOnInsert: { _id: new ObjectId(), createdAt: now },
          },
          upsert: true,
        },
      }))
    )
  }

  /** Xóa quyền của role không nằm trong `keep` (danh sách rỗng thì xóa hết). */
  async pruneExcept(
    roleId: string,
    keep: readonly PermissionDraft[]
  ): Promise<void> {
    await this.permissions.deleteMany(
      keep.length === 0
        ? { roleId }
        : {
            roleId,
            $nor: keep.map(p => ({ action: p.action, subject: p.subject })),
          }
    )
  }

  async deleteAll(roleId: string): Promise<void> {
    await this.permissions.deleteMany({ roleId })
  }

  /** Quyền của một role: bản ghi `permissions`, nếu chưa có thì phần tử nhúng cũ (chưa chuyển dữ liệu). */
  async of(roleId: string): Promise<PermissionRow[]> {
    const rows = await this.permissions.find({
      where: { roleId },
      order: PERMISSION_ORDER,
    })
    if (rows.length > 0) return rows
    return (await this.legacy([roleId])).get(roleId) ?? []
  }

  /** Quyền của nhiều role cùng lúc (một truy vấn `permissions`, thêm một truy vấn nhúng cũ nếu cần). */
  async byRoles(
    roleIds: readonly string[]
  ): Promise<Map<string, PermissionRow[]>> {
    const byRole = new Map<string, PermissionRow[]>()
    if (roleIds.length === 0) return byRole
    const rows = await this.permissions.find({
      where: { roleId: { $in: [...roleIds] } },
    })
    for (const row of rows) {
      byRole.set(row.roleId, [...(byRole.get(row.roleId) ?? []), row])
    }
    const missing = roleIds.filter(id => !byRole.has(id))
    for (const [id, legacy] of await this.legacy(missing)) {
      byRole.set(id, legacy)
    }
    return byRole
  }

  /**
   * Quyền nhúng cũ (`roles.permissions[]`) của các role chưa có bản ghi trong `permissions`. Đọc thô
   * vì entity `Role` không còn trường này. Có dữ liệu cũ nghĩa là chưa chạy migration 019 (chiều ngược):
   * vẫn dùng để không làm mất quy tắc từ chối, và ghi cảnh báo.
   */
  private async legacy(
    roleIds: readonly string[]
  ): Promise<Map<string, PermissionRow[]>> {
    const out = new Map<string, PermissionRow[]>()
    const valid = roleIds.filter(id => ObjectId.isValid(id))
    if (valid.length === 0) return out
    const docs = (await this.roles
      .aggregate([
        {
          $match: {
            _id: { $in: valid.map(id => new ObjectId(id)) },
            permissions: { $exists: true },
          },
        },
        { $project: { permissions: 1 } },
      ])
      .toArray()) as Array<{ _id: ObjectId; permissions: PermissionRow[] }>
    for (const doc of docs) {
      if (!Array.isArray(doc.permissions) || doc.permissions.length === 0) {
        continue
      }
      this.logger.warn(
        `Role ${doc._id.toString()} còn quyền nhúng chưa chuyển sang collection "permissions": chạy migration 019 (--rollback --only=019 --apply)`
      )
      out.set(doc._id.toString(), doc.permissions)
    }
    return out
  }
}
