import type { MigrationOptions, MigrationReport } from './migration.types'

/**
 * Migration 040: gỡ lớp RBAC động (vai trò tùy chỉnh, bảng quyền, `users.roleId`).
 * - Sao lưu trước khi xóa: `roles` -> `roles_removed_backup`, `permissions` -> `permissions_removed_backup`,
 *   `users.roleId` -> `user_role_ids_removed_backup` (`_id` = id tài khoản, kèm `roleId`).
 * - Chỉ xóa khi số bản sao lưu đủ bằng nguồn; thiếu thì ghi vào `errors` và không xóa gì.
 * - Mặc định dry-run; chỉ ghi khi truyền `{ dryRun: false }`. Idempotent: chạy lại không đổi gì thêm.
 * - `rollback` khôi phục `roles`, `permissions` và `roleId` từ bản sao lưu (chỉ cho tài khoản còn tồn tại),
 *   không xóa bản sao lưu; dọn bản sao lưu là việc thủ công sau khi chắc chắn.
 */
export const REMOVE_DYNAMIC_RBAC_MIGRATION_ID = '040-remove-dynamic-rbac'

export const ROLES_BACKUP_COLLECTION = 'roles_removed_backup'
export const PERMISSIONS_BACKUP_COLLECTION = 'permissions_removed_backup'
export const USER_ROLE_IDS_BACKUP_COLLECTION = 'user_role_ids_removed_backup'

type Doc = Record<string, unknown>

export interface RemoveDynamicRbacCollection {
  find(
    filter?: Doc,
    options?: { projection?: Doc }
  ): { toArray(): Promise<Doc[]> }
  insertMany(docs: Doc[]): Promise<unknown>
  updateMany(filter: Doc, update: Doc): Promise<unknown>
  deleteMany(filter: Doc): Promise<unknown>
}

export interface RemoveDynamicRbacDatabase {
  collection(name: string): RemoveDynamicRbacCollection
}

const modified = (result: unknown): number =>
  (result as { modifiedCount?: number } | null)?.modifiedCount ?? 0

const idOf = (doc: Doc): string => String(doc._id)

/** Chỉ chèn các bản ghi chưa có trong `target` (so theo `_id`), trả về số bản ghi đã chèn. */
async function insertMissing(
  target: RemoveDynamicRbacCollection,
  docs: Doc[]
): Promise<number> {
  if (docs.length === 0) return 0
  const existing = new Set(
    (await target.find({}, { projection: { _id: 1 } }).toArray()).map(idOf)
  )
  const missing = docs.filter(doc => !existing.has(idOf(doc)))
  if (missing.length > 0) await target.insertMany(missing)
  return missing.length
}

async function countByIds(
  target: RemoveDynamicRbacCollection,
  docs: Doc[]
): Promise<number> {
  const present = new Set(
    (await target.find({}, { projection: { _id: 1 } }).toArray()).map(idOf)
  )
  return docs.filter(doc => present.has(idOf(doc))).length
}

export async function migrateRemoveDynamicRbac(
  database: RemoveDynamicRbacDatabase,
  options: MigrationOptions = {}
): Promise<MigrationReport> {
  const dryRun = options.dryRun ?? true
  const errors: string[] = []
  const roles = database.collection('roles')
  const permissions = database.collection('permissions')
  const users = database.collection('users')

  const roleDocs = await roles.find({}).toArray()
  const permissionDocs = await permissions.find({}).toArray()
  const userDocs = await users
    .find({ roleId: { $exists: true } }, { projection: { roleId: 1 } })
    .toArray()
  const userBackups = userDocs.map(u => ({ _id: u._id, roleId: u.roleId }))
  const scanned = roleDocs.length + permissionDocs.length + userDocs.length

  let updated = 0
  if (!dryRun && scanned > 0) {
    const rolesBackup = database.collection(ROLES_BACKUP_COLLECTION)
    const permissionsBackup = database.collection(PERMISSIONS_BACKUP_COLLECTION)
    const userIdsBackup = database.collection(USER_ROLE_IDS_BACKUP_COLLECTION)

    await insertMissing(rolesBackup, roleDocs)
    await insertMissing(permissionsBackup, permissionDocs)
    await insertMissing(userIdsBackup, userBackups)

    const backedUp = {
      roles: await countByIds(rolesBackup, roleDocs),
      permissions: await countByIds(permissionsBackup, permissionDocs),
      userIds: await countByIds(userIdsBackup, userBackups),
    }
    if (backedUp.roles !== roleDocs.length) {
      errors.push(
        `Sao lưu roles thiếu: ${backedUp.roles}/${roleDocs.length}; không xóa dữ liệu`
      )
    }
    if (backedUp.permissions !== permissionDocs.length) {
      errors.push(
        `Sao lưu permissions thiếu: ${backedUp.permissions}/${permissionDocs.length}; không xóa dữ liệu`
      )
    }
    if (backedUp.userIds !== userBackups.length) {
      errors.push(
        `Sao lưu roleId thiếu: ${backedUp.userIds}/${userBackups.length}; không xóa dữ liệu`
      )
    }

    if (errors.length === 0) {
      updated += modified(
        await users.updateMany(
          { roleId: { $exists: true } },
          { $unset: { roleId: '' } }
        )
      )
      await roles.deleteMany({})
      await permissions.deleteMany({})
      updated += roleDocs.length + permissionDocs.length
    }
  }

  return {
    migrationId: REMOVE_DYNAMIC_RBAC_MIGRATION_ID,
    scanned,
    updated,
    skipped: 0,
    errors,
    dryRun,
  }
}

export async function rollbackRemoveDynamicRbac(
  database: RemoveDynamicRbacDatabase,
  options: MigrationOptions = {}
): Promise<MigrationReport> {
  const dryRun = options.dryRun ?? true
  const rolesBackup = await database
    .collection(ROLES_BACKUP_COLLECTION)
    .find({})
    .toArray()
  const permissionsBackup = await database
    .collection(PERMISSIONS_BACKUP_COLLECTION)
    .find({})
    .toArray()
  const userIdsBackup = await database
    .collection(USER_ROLE_IDS_BACKUP_COLLECTION)
    .find({})
    .toArray()
  const scanned =
    rolesBackup.length + permissionsBackup.length + userIdsBackup.length

  let updated = 0
  let skipped = 0
  if (!dryRun) {
    updated += await insertMissing(database.collection('roles'), rolesBackup)
    updated += await insertMissing(
      database.collection('permissions'),
      permissionsBackup
    )
    const users = database.collection('users')
    for (const backup of userIdsBackup) {
      const restored = modified(
        await users.updateMany(
          { _id: backup._id, roleId: { $exists: false } },
          { $set: { roleId: backup.roleId } }
        )
      )
      if (restored === 0) skipped++
      updated += restored
    }
  }

  return {
    migrationId: REMOVE_DYNAMIC_RBAC_MIGRATION_ID,
    scanned,
    updated,
    skipped,
    errors: [],
    dryRun,
  }
}
