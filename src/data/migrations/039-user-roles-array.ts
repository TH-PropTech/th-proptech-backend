import type { MigrationOptions, MigrationReport } from './migration.types'

/**
 * Migration 039: thay `users.userType` (một chuỗi) bằng `users.roles` (mảng vai trò).
 * - `tenant` / `landlord` -> `['tenant','landlord']`, `staff` -> `['staff']`, `admin` -> `['admin']`.
 * - `userType` ngoài bốn giá trị KHÔNG bị đổi, được ghi vào `errors` (chặn checkpoint).
 *
 * - Mặc định dry-run; chỉ ghi khi truyền `{ dryRun: false }`. Idempotent: chạy lại không đổi gì thêm.
 * - `rollback` suy `userType` từ `roles` (`admin`, `staff`, còn lại `tenant`) rồi xóa `roles`.
 */
export const USER_ROLES_ARRAY_MIGRATION_ID = '039-user-roles-array'

type Doc = Record<string, unknown>

export interface UserRolesCollection {
  find(
    filter?: Doc,
    options?: { projection?: Doc }
  ): { toArray(): Promise<Doc[]> }
  updateMany(filter: Doc, update: Doc): Promise<unknown>
}

export interface UserRolesDatabase {
  collection(name: string): UserRolesCollection
}

const ROLES_BY_USER_TYPE: Record<string, string[]> = {
  tenant: ['tenant', 'landlord'],
  landlord: ['tenant', 'landlord'],
  staff: ['staff'],
  admin: ['admin'],
}

const modified = (result: unknown): number =>
  (result as { modifiedCount?: number } | null)?.modifiedCount ?? 0

export async function migrateUserRolesArray(
  database: UserRolesDatabase,
  options: MigrationOptions = {}
): Promise<MigrationReport> {
  const dryRun = options.dryRun ?? true
  const errors: string[] = []
  const users = database.collection('users')

  const legacy = await users
    .find({ userType: { $exists: true } }, { projection: { userType: 1 } })
    .toArray()
  const known = legacy.filter(u => String(u.userType) in ROLES_BY_USER_TYPE)
  for (const u of legacy) {
    if (!(String(u.userType) in ROLES_BY_USER_TYPE)) {
      errors.push(
        `Tài khoản ${String(u._id)} có userType không hợp lệ: ${String(u.userType)}`
      )
    }
  }

  let updated = 0
  if (!dryRun) {
    for (const userType of Object.keys(ROLES_BY_USER_TYPE)) {
      updated += modified(
        await users.updateMany(
          { userType },
          {
            $set: { roles: ROLES_BY_USER_TYPE[userType] },
            $unset: { userType: '' },
          }
        )
      )
    }
  }

  return {
    migrationId: USER_ROLES_ARRAY_MIGRATION_ID,
    scanned: legacy.length,
    updated,
    skipped: legacy.length - known.length,
    errors,
    dryRun,
  }
}

function userTypeFromRoles(roles: unknown): string {
  const list = Array.isArray(roles) ? roles : []
  if (list.includes('admin')) return 'admin'
  if (list.includes('staff')) return 'staff'
  return 'tenant'
}

export async function rollbackUserRolesArray(
  database: UserRolesDatabase,
  options: MigrationOptions = {}
): Promise<MigrationReport> {
  const dryRun = options.dryRun ?? true
  const users = database.collection('users')

  const withRoles = await users
    .find(
      { roles: { $exists: true }, userType: { $exists: false } },
      { projection: { roles: 1 } }
    )
    .toArray()

  let updated = 0
  if (!dryRun) {
    for (const u of withRoles) {
      updated += modified(
        await users.updateMany(
          { _id: u._id },
          {
            $set: { userType: userTypeFromRoles(u.roles) },
            $unset: { roles: '' },
          }
        )
      )
    }
  }

  return {
    migrationId: USER_ROLES_ARRAY_MIGRATION_ID,
    scanned: withRoles.length,
    updated,
    skipped: 0,
    errors: [],
    dryRun,
  }
}
