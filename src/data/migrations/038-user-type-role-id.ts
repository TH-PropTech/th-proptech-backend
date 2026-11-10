import type { MigrationOptions, MigrationReport } from './migration.types'

/**
 * Migration 038: đổi tên trường trên collection `users`.
 * - `role` -> `userType` (loại người dùng: tenant, landlord, staff, admin).
 * - `permissionProfile` (tên `Role.name`) -> `roleId` (chuỗi `_id` của `Role`).
 *
 * - Mặc định dry-run; chỉ ghi khi truyền `{ dryRun: false }`. Idempotent: chạy lại không đổi gì thêm.
 * - Người dùng có `permissionProfile` không khớp role nào KHÔNG bị đổi, được ghi vào `errors`
 *   (chặn checkpoint) để người vận hành xử lý rồi chạy lại.
 * - `rollback` đưa dữ liệu về trạng thái cũ: `userType` -> `role`, `roleId` -> tên role.
 */
export const USER_TYPE_ROLE_ID_MIGRATION_ID = '038-user-type-role-id'

type Doc = Record<string, unknown>

export interface UserTypeRoleIdCollection {
  find(
    filter?: Doc,
    options?: { projection?: Doc }
  ): { toArray(): Promise<Doc[]> }
  countDocuments(filter?: Doc): Promise<number>
  updateMany(filter: Doc, update: Doc): Promise<unknown>
}

export interface UserTypeRoleIdDatabase {
  collection(name: string): UserTypeRoleIdCollection
}

const modified = (result: unknown): number =>
  (result as { modifiedCount?: number } | null)?.modifiedCount ?? 0

async function loadRoleMaps(roles: UserTypeRoleIdCollection): Promise<{
  idByName: Map<string, string>
  nameById: Map<string, string>
}> {
  const rows = await roles
    .find({}, { projection: { _id: 1, name: 1 } })
    .toArray()
  const idByName = new Map<string, string>()
  const nameById = new Map<string, string>()
  for (const row of rows) {
    if (typeof row.name !== 'string' || row._id == null) continue
    const id = (row._id as { toString(): string }).toString()
    idByName.set(row.name, id)
    nameById.set(id, row.name)
  }
  return { idByName, nameById }
}

export async function migrateUserTypeRoleId(
  database: UserTypeRoleIdDatabase,
  options: MigrationOptions = {}
): Promise<MigrationReport> {
  const dryRun = options.dryRun ?? true
  const errors: string[] = []
  const users = database.collection('users')
  const { idByName } = await loadRoleMaps(database.collection('roles'))

  const renameFilter = { role: { $exists: true }, userType: { $exists: false } }
  const profiled = (await users
    .find(
      { permissionProfile: { $type: 'string', $ne: '' } },
      { projection: { permissionProfile: 1 } }
    )
    .toArray()) as Array<{ permissionProfile: string }>
  const names = [...new Set(profiled.map(u => u.permissionProfile))]
  const unmapped = names.filter(name => !idByName.has(name))
  for (const name of unmapped) {
    errors.push(`Không tìm thấy role "${name}" cho permissionProfile`)
  }

  const toRename = await users.countDocuments(renameFilter)
  const scanned = toRename + profiled.length
  let updated = 0

  if (!dryRun) {
    updated += modified(
      await users.updateMany(renameFilter, { $rename: { role: 'userType' } })
    )
    for (const name of names) {
      const id = idByName.get(name)
      if (!id) continue
      updated += modified(
        await users.updateMany(
          { permissionProfile: name },
          { $set: { roleId: id }, $unset: { permissionProfile: '' } }
        )
      )
    }
    await users.updateMany(
      { permissionProfile: { $in: [null, ''] } },
      { $unset: { permissionProfile: '' } }
    )
  }

  return {
    migrationId: USER_TYPE_ROLE_ID_MIGRATION_ID,
    scanned,
    updated,
    skipped: unmapped.length,
    errors,
    dryRun,
  }
}

export async function rollbackUserTypeRoleId(
  database: UserTypeRoleIdDatabase,
  options: MigrationOptions = {}
): Promise<MigrationReport> {
  const dryRun = options.dryRun ?? true
  const errors: string[] = []
  const users = database.collection('users')
  const { nameById } = await loadRoleMaps(database.collection('roles'))

  const renameFilter = { userType: { $exists: true }, role: { $exists: false } }
  const withRole = (await users
    .find(
      { roleId: { $type: 'string', $ne: '' } },
      { projection: { roleId: 1 } }
    )
    .toArray()) as Array<{ roleId: string }>
  const ids = [...new Set(withRole.map(u => u.roleId))]
  const unmapped = ids.filter(id => !nameById.has(id))
  for (const id of unmapped) {
    errors.push(`Không tìm thấy role có _id "${id}" cho roleId`)
  }

  const scanned = (await users.countDocuments(renameFilter)) + withRole.length
  let updated = 0

  if (!dryRun) {
    updated += modified(
      await users.updateMany(renameFilter, { $rename: { userType: 'role' } })
    )
    for (const id of ids) {
      const name = nameById.get(id)
      if (!name) continue
      updated += modified(
        await users.updateMany(
          { roleId: id },
          { $set: { permissionProfile: name }, $unset: { roleId: '' } }
        )
      )
    }
    await users.updateMany(
      { roleId: { $in: [null, ''] } },
      { $unset: { roleId: '' } }
    )
  }

  return {
    migrationId: USER_TYPE_ROLE_ID_MIGRATION_ID,
    scanned,
    updated,
    skipped: unmapped.length,
    errors,
    dryRun,
  }
}
