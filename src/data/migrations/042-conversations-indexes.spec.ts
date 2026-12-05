/* eslint-disable @typescript-eslint/explicit-function-return-type -- fixture factories trong test */
import {
  CONVERSATION_INDEXES,
  migrateConversationsIndexes,
  rollbackConversationsIndexes,
} from './042-conversations-indexes'

function fakeDb(existing: string[] = []) {
  const names = new Set(existing)
  const collection = {
    indexExists: jest.fn((name: string) => Promise.resolve(names.has(name))),
    createIndex: jest.fn((_keys: unknown, options: { name: string }) => {
      names.add(options.name)
      return Promise.resolve(options.name)
    }),
    dropIndex: jest.fn((name: string) => {
      names.delete(name)
      return Promise.resolve()
    }),
  }
  return { db: { collection: () => collection }, collection, names }
}

describe('042-conversations-indexes', () => {
  it('dry-run không tạo chỉ mục', async () => {
    const { db, collection } = fakeDb()
    const report = await migrateConversationsIndexes(db)
    expect(report).toMatchObject({ dryRun: true, updated: 3 })
    expect(collection.createIndex).not.toHaveBeenCalled()
  })

  it('apply tạo 3 chỉ mục, chạy lại không tạo thêm, rollback xóa hết', async () => {
    const { db, collection, names } = fakeDb()
    await migrateConversationsIndexes(db, { dryRun: false })
    expect(names.size).toBe(CONVERSATION_INDEXES.length)
    expect(collection.createIndex).toHaveBeenCalledWith(
      { tenantId: 1, landlordId: 1, apartmentId: 1 },
      { name: 'conversations_participants_apartment_unique', unique: true }
    )

    const again = await migrateConversationsIndexes(db, { dryRun: false })
    expect(again.updated).toBe(0)

    await rollbackConversationsIndexes(db, { dryRun: false })
    expect(names.size).toBe(0)
  })

  it('collection chưa tồn tại: dry-run báo cần tạo, rollback không lỗi', async () => {
    const missing = Object.assign(new Error('ns does not exist'), { code: 26 })
    const { db, collection } = fakeDb()
    collection.indexExists.mockRejectedValue(missing)
    await expect(migrateConversationsIndexes(db)).resolves.toMatchObject({
      updated: 3,
    })
    await expect(
      rollbackConversationsIndexes(db, { dryRun: false })
    ).resolves.toMatchObject({ updated: 0 })
  })
})
