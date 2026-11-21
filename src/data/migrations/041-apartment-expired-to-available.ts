import type { MigrationOptions, MigrationReport } from './migration.types'

/**
 * Migration 041: tin đăng không còn tự hết hạn, nên tin cũ `status = 'expired'` về `available`
 * và bỏ `expiresAt` (trường không còn dùng).
 *
 * - Mặc định dry-run; chỉ ghi khi truyền `{ dryRun: false }`. Idempotent.
 * - `rollback` không làm gì: không còn biết tin nào từng hết hạn.
 */
export const APARTMENT_EXPIRED_TO_AVAILABLE_MIGRATION_ID =
  '041-apartment-expired-to-available'

type Doc = Record<string, unknown>

export interface ApartmentExpiredCollection {
  countDocuments(filter?: Doc): Promise<number>
  updateMany(filter: Doc, update: Doc): Promise<unknown>
}

export interface ApartmentExpiredDatabase {
  collection(name: string): ApartmentExpiredCollection
}

const modified = (result: unknown): number =>
  (result as { modifiedCount?: number } | null)?.modifiedCount ?? 0

export async function migrateApartmentExpiredToAvailable(
  database: ApartmentExpiredDatabase,
  options: MigrationOptions = {}
): Promise<MigrationReport> {
  const dryRun = options.dryRun ?? true
  const apartments = database.collection('apartments')
  const scanned = await apartments.countDocuments({ status: 'expired' })

  let updated = 0
  if (!dryRun) {
    updated = modified(
      await apartments.updateMany(
        { status: 'expired' },
        { $set: { status: 'available' }, $unset: { expiresAt: '' } }
      )
    )
  }

  return {
    migrationId: APARTMENT_EXPIRED_TO_AVAILABLE_MIGRATION_ID,
    scanned,
    updated,
    skipped: 0,
    errors: [],
    dryRun,
  }
}

export function rollbackApartmentExpiredToAvailable(
  _database: ApartmentExpiredDatabase,
  options: MigrationOptions = {}
): Promise<MigrationReport> {
  return Promise.resolve({
    migrationId: APARTMENT_EXPIRED_TO_AVAILABLE_MIGRATION_ID,
    scanned: 0,
    updated: 0,
    skipped: 0,
    errors: [],
    dryRun: options.dryRun ?? true,
  })
}
