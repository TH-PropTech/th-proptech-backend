import {
  migrateUserRolesArray,
  rollbackUserRolesArray,
  type UserRolesCollection,
  type UserRolesDatabase,
} from './039-user-roles-array'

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

class FakeUsers implements UserRolesCollection {
  constructor(public docs: Doc[]) {}

  find(filter: Doc = {}): { toArray(): Promise<Doc[]> } {
    return {
      toArray: () => Promise.resolve(this.docs.filter(d => matches(d, filter))),
    }
  }

  updateMany(filter: Doc, update: Doc): Promise<{ modifiedCount: number }> {
    let modifiedCount = 0
    for (const doc of this.docs.filter(d => matches(d, filter))) {
      Object.assign(doc, update.$set as Doc)
      for (const key of Object.keys((update.$unset as Doc) ?? {})) {
        delete doc[key]
      }
      modifiedCount++
    }
    return Promise.resolve({ modifiedCount })
  }
}

const db = (users: FakeUsers): UserRolesDatabase => ({
  collection: () => users,
})

const seed = (): Doc[] => [
  { _id: 'a', userType: 'tenant' },
  { _id: 'b', userType: 'landlord' },
  { _id: 'c', userType: 'staff' },
  { _id: 'd', userType: 'admin' },
]

describe('migration 039 user roles array', () => {
  it('dry-run reports without writing', async () => {
    const users = new FakeUsers(seed())

    const report = await migrateUserRolesArray(db(users))

    expect(report).toMatchObject({ dryRun: true, scanned: 4, updated: 0 })
    expect(users.docs).toEqual(seed())
  })

  it('applies the mapping and removes userType', async () => {
    const users = new FakeUsers(seed())

    const report = await migrateUserRolesArray(db(users), { dryRun: false })

    expect(report).toMatchObject({ updated: 4, skipped: 0, errors: [] })
    expect(users.docs).toEqual([
      { _id: 'a', roles: ['tenant', 'landlord'] },
      { _id: 'b', roles: ['tenant', 'landlord'] },
      { _id: 'c', roles: ['staff'] },
      { _id: 'd', roles: ['admin'] },
    ])
  })

  it('is idempotent', async () => {
    const users = new FakeUsers(seed())
    await migrateUserRolesArray(db(users), { dryRun: false })
    const after = JSON.stringify(users.docs)

    const report = await migrateUserRolesArray(db(users), { dryRun: false })

    expect(report).toMatchObject({ scanned: 0, updated: 0 })
    expect(JSON.stringify(users.docs)).toBe(after)
  })

  it('reports an unknown userType and leaves that user untouched', async () => {
    const users = new FakeUsers([{ _id: 'x', userType: 'guest' }, ...seed()])

    const report = await migrateUserRolesArray(db(users), { dryRun: false })

    expect(report.skipped).toBe(1)
    expect(report.errors).toHaveLength(1)
    expect(users.docs[0]).toEqual({ _id: 'x', userType: 'guest' })
  })

  it('rolls back userType from roles', async () => {
    const users = new FakeUsers(seed())
    await migrateUserRolesArray(db(users), { dryRun: false })

    const report = await rollbackUserRolesArray(db(users), { dryRun: false })

    expect(report.updated).toBe(4)
    expect(users.docs).toEqual([
      { _id: 'a', userType: 'tenant' },
      { _id: 'b', userType: 'tenant' },
      { _id: 'c', userType: 'staff' },
      { _id: 'd', userType: 'admin' },
    ])
  })
})
