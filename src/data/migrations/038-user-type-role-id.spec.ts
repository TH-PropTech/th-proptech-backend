import {
  migrateUserTypeRoleId,
  rollbackUserTypeRoleId,
  type UserTypeRoleIdCollection,
  type UserTypeRoleIdDatabase,
} from './038-user-type-role-id'

type Doc = Record<string, unknown>

/** Bộ lọc tối thiểu: so sánh bằng, $exists, $in, $type:'string' + $ne. */
function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([field, cond]) => {
    const value = doc[field]
    if (cond === null || typeof cond !== 'object') return value === cond
    const c = cond as Doc
    if ('$exists' in c) return (value !== undefined) === c.$exists
    if ('$in' in c) return (c.$in as unknown[]).includes(value ?? null)
    if ('$type' in c) return typeof value === 'string' && value !== c.$ne
    return false
  })
}

class FakeCollection implements UserTypeRoleIdCollection {
  constructor(public docs: Doc[]) {}

  find(filter: Doc = {}): { toArray(): Promise<Doc[]> } {
    return {
      toArray: () => Promise.resolve(this.docs.filter(d => matches(d, filter))),
    }
  }

  countDocuments(filter: Doc = {}): Promise<number> {
    return Promise.resolve(this.docs.filter(d => matches(d, filter)).length)
  }

  updateMany(filter: Doc, update: Doc): Promise<{ modifiedCount: number }> {
    let modifiedCount = 0
    for (const doc of this.docs.filter(d => matches(d, filter))) {
      Object.assign(doc, update.$set as Doc)
      for (const key of Object.keys((update.$unset as Doc) ?? {})) {
        delete doc[key]
      }
      for (const [from, to] of Object.entries((update.$rename as Doc) ?? {})) {
        doc[to as string] = doc[from]
        delete doc[from]
      }
      modifiedCount++
    }
    return Promise.resolve({ modifiedCount })
  }
}

function database(users: Doc[], roles: Doc[]): UserTypeRoleIdDatabase {
  const byName: Record<string, FakeCollection> = {
    users: new FakeCollection(users),
    roles: new FakeCollection(roles),
  }
  return { collection: name => byName[name] as FakeCollection }
}

const ROLES = [{ _id: 'r1', name: 'kyc-reviewer' }]

describe('migration 038 user type and role id', () => {
  it('dry-run reports counts and writes nothing', async () => {
    const users = [{ role: 'staff', permissionProfile: 'kyc-reviewer' }]
    const report = await migrateUserTypeRoleId(database(users, ROLES))
    expect(report).toMatchObject({ dryRun: true, updated: 0, errors: [] })
    expect(report.scanned).toBe(2)
    expect(users[0]).toEqual({
      role: 'staff',
      permissionProfile: 'kyc-reviewer',
    })
  })

  it('renames role to userType and maps the profile name to the role id', async () => {
    const users: Doc[] = [
      { role: 'staff', permissionProfile: 'kyc-reviewer' },
      { role: 'tenant', permissionProfile: null },
      { role: 'admin' },
    ]
    const report = await migrateUserTypeRoleId(database(users, ROLES), {
      dryRun: false,
    })
    expect(report.errors).toEqual([])
    expect(users).toEqual([
      { userType: 'staff', roleId: 'r1' },
      { userType: 'tenant' },
      { userType: 'admin' },
    ])
  })

  it('leaves users with an unknown profile untouched and reports them', async () => {
    const users: Doc[] = [{ role: 'staff', permissionProfile: 'gone' }]
    const report = await migrateUserTypeRoleId(database(users, ROLES), {
      dryRun: false,
    })
    expect(report.errors).toHaveLength(1)
    expect(report.skipped).toBe(1)
    expect(users[0]).toEqual({ userType: 'staff', permissionProfile: 'gone' })
  })

  it('is idempotent', async () => {
    const users: Doc[] = [{ role: 'staff', permissionProfile: 'kyc-reviewer' }]
    const db = database(users, ROLES)
    await migrateUserTypeRoleId(db, { dryRun: false })
    const again = await migrateUserTypeRoleId(db, { dryRun: false })
    expect(again).toMatchObject({ scanned: 0, updated: 0, errors: [] })
    expect(users).toEqual([{ userType: 'staff', roleId: 'r1' }])
  })

  it('rollback restores role and the profile name', async () => {
    const users: Doc[] = [
      { userType: 'staff', roleId: 'r1' },
      { userType: 'tenant' },
    ]
    const report = await rollbackUserTypeRoleId(database(users, ROLES), {
      dryRun: false,
    })
    expect(report.errors).toEqual([])
    expect(users).toEqual([
      { role: 'staff', permissionProfile: 'kyc-reviewer' },
      { role: 'tenant' },
    ])
  })
})
