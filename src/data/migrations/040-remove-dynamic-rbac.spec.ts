import {
  migrateRemoveDynamicRbac,
  rollbackRemoveDynamicRbac,
  ROLES_BACKUP_COLLECTION,
  PERMISSIONS_BACKUP_COLLECTION,
  USER_ROLE_IDS_BACKUP_COLLECTION,
  type RemoveDynamicRbacCollection,
  type RemoveDynamicRbacDatabase,
} from './040-remove-dynamic-rbac'

type Doc = Record<string, unknown>

function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([field, cond]) => {
    const value = doc[field]
    if (cond === null || typeof cond !== 'object') return value === cond
    const c = cond as Doc
    if ('$exists' in c) return (value !== undefined) === c.$exists
    return false
  })
}

class FakeCollection implements RemoveDynamicRbacCollection {
  constructor(public docs: Doc[] = []) {}

  find(filter: Doc = {}): { toArray(): Promise<Doc[]> } {
    return {
      toArray: () =>
        Promise.resolve(
          this.docs.filter(d => matches(d, filter)).map(d => ({ ...d }))
        ),
    }
  }

  insertMany(docs: Doc[]): Promise<unknown> {
    this.docs.push(...docs.map(d => ({ ...d })))
    return Promise.resolve({ insertedCount: docs.length })
  }

  updateMany(filter: Doc, update: Doc): Promise<{ modifiedCount: number }> {
    let modifiedCount = 0
    for (const doc of this.docs.filter(d => matches(d, filter))) {
      Object.assign(doc, (update.$set as Doc) ?? {})
      for (const key of Object.keys((update.$unset as Doc) ?? {})) {
        delete doc[key]
      }
      modifiedCount++
    }
    return Promise.resolve({ modifiedCount })
  }

  deleteMany(filter: Doc): Promise<unknown> {
    this.docs = this.docs.filter(d => !matches(d, filter))
    return Promise.resolve({})
  }
}

function build(): {
  db: RemoveDynamicRbacDatabase
  cols: Record<string, FakeCollection>
} {
  const cols: Record<string, FakeCollection> = {
    roles: new FakeCollection([
      { _id: 'r1', name: 'staff', permissions: [{ action: 'read' }] },
      { _id: 'r2', name: 'custom', baseRole: 'staff' },
    ]),
    permissions: new FakeCollection([
      { _id: 'p1', roleId: 'r2', action: 'read', subject: 'Kyc' },
    ]),
    users: new FakeCollection([
      { _id: 'u1', roles: ['staff'], roleId: 'r2' },
      { _id: 'u2', roles: ['tenant', 'landlord'] },
    ]),
  }
  const db: RemoveDynamicRbacDatabase = {
    collection: name => (cols[name] ??= new FakeCollection()),
  }
  return { db, cols }
}

describe('migration 040 remove dynamic rbac', () => {
  it('dry-run reports counts without writing', async () => {
    const { db, cols } = build()

    const report = await migrateRemoveDynamicRbac(db)

    expect(report).toMatchObject({ dryRun: true, scanned: 4, updated: 0 })
    expect(cols.roles?.docs).toHaveLength(2)
    expect(cols.permissions?.docs).toHaveLength(1)
    expect(cols.users?.docs[0]).toHaveProperty('roleId', 'r2')
    expect(cols[ROLES_BACKUP_COLLECTION]).toBeUndefined()
  })

  it('backs up first, then removes roles, permissions and roleId', async () => {
    const { db, cols } = build()

    const report = await migrateRemoveDynamicRbac(db, { dryRun: false })

    expect(report).toMatchObject({ dryRun: false, errors: [] })
    expect(report.updated).toBe(4)
    expect(cols[ROLES_BACKUP_COLLECTION]?.docs.map(d => d._id)).toEqual([
      'r1',
      'r2',
    ])
    expect(cols[PERMISSIONS_BACKUP_COLLECTION]?.docs).toHaveLength(1)
    expect(cols[USER_ROLE_IDS_BACKUP_COLLECTION]?.docs).toEqual([
      { _id: 'u1', roleId: 'r2' },
    ])
    expect(cols.roles?.docs).toEqual([])
    expect(cols.permissions?.docs).toEqual([])
    expect(cols.users?.docs[0]).not.toHaveProperty('roleId')
    expect(cols.users?.docs[0]).toHaveProperty('roles', ['staff'])
  })

  it('does not delete anything when a backup is incomplete', async () => {
    const { db, cols } = build()
    const real = db.collection(ROLES_BACKUP_COLLECTION)
    real.insertMany = (): Promise<unknown> => Promise.resolve({})

    const report = await migrateRemoveDynamicRbac(db, { dryRun: false })

    expect(report.errors.length).toBeGreaterThan(0)
    expect(report.updated).toBe(0)
    expect(cols.roles?.docs).toHaveLength(2)
    expect(cols.users?.docs[0]).toHaveProperty('roleId', 'r2')
  })

  it('is idempotent on a second run', async () => {
    const { db, cols } = build()
    await migrateRemoveDynamicRbac(db, { dryRun: false })
    const backupSize = cols[ROLES_BACKUP_COLLECTION]?.docs.length

    const again = await migrateRemoveDynamicRbac(db, { dryRun: false })

    expect(again).toMatchObject({ scanned: 0, updated: 0, errors: [] })
    expect(cols[ROLES_BACKUP_COLLECTION]?.docs).toHaveLength(backupSize ?? -1)
  })

  it('rollback restores roles, permissions and roleId from the backup', async () => {
    const { db, cols } = build()
    await migrateRemoveDynamicRbac(db, { dryRun: false })

    const dry = await rollbackRemoveDynamicRbac(db)
    expect(dry).toMatchObject({ dryRun: true, updated: 0, scanned: 4 })
    expect(cols.roles?.docs).toEqual([])

    const report = await rollbackRemoveDynamicRbac(db, { dryRun: false })

    expect(report).toMatchObject({ dryRun: false, updated: 4, skipped: 0 })
    expect(cols.roles?.docs.map(d => d._id)).toEqual(['r1', 'r2'])
    expect(cols.permissions?.docs).toHaveLength(1)
    expect(cols.users?.docs[0]).toHaveProperty('roleId', 'r2')
  })

  it('rollback skips accounts that no longer exist and is repeatable', async () => {
    const { db, cols } = build()
    await migrateRemoveDynamicRbac(db, { dryRun: false })
    cols.users!.docs = cols.users!.docs.filter(d => d._id !== 'u1')

    const report = await rollbackRemoveDynamicRbac(db, { dryRun: false })
    expect(report.skipped).toBe(1)

    const again = await rollbackRemoveDynamicRbac(db, { dryRun: false })
    expect(again.updated).toBe(0)
    expect(cols.roles?.docs).toHaveLength(2)
  })
})
