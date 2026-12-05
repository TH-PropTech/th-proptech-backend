import type { MigrationOptions, MigrationReport } from './migration.types'

/**
 * Migration 042: chỉ mục cho collection `conversations` (nhắn tin trực tiếp).
 *
 * - Unique (tenantId, landlordId, apartmentId): mỗi bộ chỉ một hội thoại, upsert đồng thời
 *   không tạo bản trùng.
 * - (tenantId, updatedAt) và (landlordId, updatedAt): danh sách hội thoại theo tin mới nhất.
 * - Mặc định dry-run; `createIndex` idempotent. Rollback xóa đúng ba chỉ mục này.
 */
export const CONVERSATIONS_INDEXES_MIGRATION_ID = '042-conversations-indexes'

type IndexKeys = Record<string, 1 | -1>

export interface ConversationsIndexCollection {
  createIndex(
    keys: IndexKeys,
    options: { name: string; unique?: boolean }
  ): Promise<string>
  dropIndex(name: string): Promise<unknown>
  indexExists(name: string): Promise<boolean>
}

export interface ConversationsIndexDatabase {
  collection(name: string): ConversationsIndexCollection
}

export const CONVERSATION_INDEXES: Array<{
  keys: IndexKeys
  options: { name: string; unique?: boolean }
}> = [
  {
    keys: { tenantId: 1, landlordId: 1, apartmentId: 1 },
    options: {
      name: 'conversations_participants_apartment_unique',
      unique: true,
    },
  },
  {
    keys: { tenantId: 1, updatedAt: -1 },
    options: { name: 'conversations_tenant_updated' },
  },
  {
    keys: { landlordId: 1, updatedAt: -1 },
    options: { name: 'conversations_landlord_updated' },
  },
]

const NAMESPACE_NOT_FOUND = 26

/** Collection chưa tồn tại (DB mới, chưa có hội thoại nào) thì coi như chưa có chỉ mục. */
async function hasIndex(
  collection: ConversationsIndexCollection,
  name: string
): Promise<boolean> {
  try {
    return await collection.indexExists(name)
  } catch (error: unknown) {
    if ((error as { code?: number }).code === NAMESPACE_NOT_FOUND) return false
    throw error
  }
}

const report = (
  updated: number,
  dryRun: boolean,
  errors: string[] = []
): MigrationReport => ({
  migrationId: CONVERSATIONS_INDEXES_MIGRATION_ID,
  scanned: CONVERSATION_INDEXES.length,
  updated,
  skipped: CONVERSATION_INDEXES.length - updated,
  errors,
  dryRun,
})

export async function migrateConversationsIndexes(
  database: ConversationsIndexDatabase,
  options: MigrationOptions = {}
): Promise<MigrationReport> {
  const dryRun = options.dryRun ?? true
  const conversations = database.collection('conversations')
  let created = 0
  for (const index of CONVERSATION_INDEXES) {
    if (await hasIndex(conversations, index.options.name)) continue
    if (!dryRun) await conversations.createIndex(index.keys, index.options)
    created += 1
  }
  return report(created, dryRun)
}

export async function rollbackConversationsIndexes(
  database: ConversationsIndexDatabase,
  options: MigrationOptions = {}
): Promise<MigrationReport> {
  const dryRun = options.dryRun ?? true
  const conversations = database.collection('conversations')
  let dropped = 0
  for (const index of CONVERSATION_INDEXES) {
    if (!(await hasIndex(conversations, index.options.name))) continue
    if (!dryRun) await conversations.dropIndex(index.options.name)
    dropped += 1
  }
  return report(dropped, dryRun)
}
