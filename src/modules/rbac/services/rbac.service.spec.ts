import {
  BadRequestException,
  ConflictException,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import { ObjectId } from 'mongodb'
import { getMetadataArgsStorage, type MongoRepository } from 'typeorm'
import type { User } from '../../users/schemas/user.schema'
import { DEFAULT_ROLES, RBAC_ACTIONS, RBAC_SUBJECTS } from '../rbac.constants'
import {
  MAX_ROLE_PERMISSIONS,
  PERMISSION_UNIQUE_INDEX_NAME,
  Permission,
  type Role,
} from '../schemas/role.schema'
import { RbacService } from './rbac.service'
import { RolePermissionStore } from './role-permission.store'

interface MockRepo {
  find: jest.Mock
  findOne: jest.Mock
  countBy: jest.Mock
  create: jest.Mock
  save: jest.Mock
  delete: jest.Mock
  updateOne: jest.Mock
  aggregate: jest.Mock
}

/** Quyền nhúng cũ (`roles.permissions[]`) đọc thô qua `aggregate` khi chưa chạy migration. */
interface LegacyDoc {
  _id: ObjectId
  permissions: Array<Omit<Permission, 'roleId'>>
}

function mockRepo(): MockRepo {
  return {
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn(),
    countBy: jest.fn().mockResolvedValue(0),
    create: jest.fn((entity: unknown) => entity),
    save: jest.fn((entity: unknown) =>
      Promise.resolve({ _id: new ObjectId(), ...(entity as object) })
    ),
    delete: jest.fn(),
    updateOne: jest
      .fn()
      .mockResolvedValue({ matchedCount: 1, modifiedCount: 1 }),
    aggregate: jest.fn(() => ({
      toArray: (): Promise<unknown[]> => Promise.resolve([]),
    })),
  }
}

type Where = { roleId: string | { $in: string[] } }
type Op = {
  updateOne: {
    filter: { roleId: string; action: string; subject: string }
    update: {
      $set: { allowed: boolean; updatedAt: Date }
      $setOnInsert: { _id: ObjectId; createdAt: Date }
    }
    upsert: boolean
  }
}
type DeleteQuery = {
  roleId: string
  $nor?: Array<{ action: string; subject: string }>
}

/**
 * Collection `permissions` trong bộ nhớ: đủ để kiểm tra upsert theo khóa duy nhất, xóa quyền thừa và
 * đọc theo `roleId`, thay vì kiểm tra từng lời gọi mock.
 */
class FakePermissions {
  rows: Permission[] = []

  find = jest.fn(
    (opts: {
      where: Where
      order?: { subject: string; action: string }
    }): Promise<Permission[]> => {
      const { roleId } = opts.where
      const ids = typeof roleId === 'string' ? [roleId] : roleId.$in
      const hit = this.rows.filter(r => ids.includes(r.roleId))
      return Promise.resolve(
        opts.order
          ? [...hit].sort(
              (a, b) =>
                a.subject.localeCompare(b.subject) ||
                a.action.localeCompare(b.action)
            )
          : hit
      )
    }
  )

  insertMany = jest.fn((docs: Permission[]): Promise<void> => {
    this.rows.push(...docs)
    return Promise.resolve()
  })

  bulkWrite = jest.fn((ops: Op[]): Promise<void> => {
    for (const { updateOne: op } of ops) {
      const { roleId, action, subject } = op.filter
      const found = this.rows.find(
        r => r.roleId === roleId && r.action === action && r.subject === subject
      )
      if (found) {
        Object.assign(found, op.update.$set)
      } else {
        this.rows.push({
          ...op.filter,
          ...op.update.$set,
          ...op.update.$setOnInsert,
        })
      }
    }
    return Promise.resolve()
  })

  /** `$nor` liệt kê các cặp phải giữ lại: xóa quyền của role không khớp cặp nào (không có `$nor` thì xóa hết). */
  deleteMany = jest.fn((query: DeleteQuery): Promise<void> => {
    const kept = (r: Permission): boolean =>
      (query.$nor ?? []).some(
        k => k.action === r.action && k.subject === r.subject
      )
    this.rows = this.rows.filter(r => r.roleId !== query.roleId || kept(r))
    return Promise.resolve()
  })

  forRole(roleId: string): Permission[] {
    return this.rows.filter(r => r.roleId === roleId)
  }
}

interface MockUsers {
  countBy: jest.Mock
  updateMany: jest.Mock
  aggregate: jest.Mock
}

function mockUsers(profile: string | null = null): MockUsers {
  return {
    countBy: jest.fn().mockResolvedValue(0),
    updateMany: jest.fn().mockResolvedValue({ modifiedCount: 0 }),
    aggregate: jest.fn(() => ({
      toArray: (): Promise<unknown[]> => Promise.resolve([{ roleId: profile }]),
    })),
  }
}

function permRow(
  roleId: string,
  action: string,
  subject: string,
  allowed = true,
  overrides: Partial<Permission> = {}
): Permission {
  return {
    _id: new ObjectId(),
    roleId,
    action,
    subject,
    allowed,
    createdAt: new Date(2026, 0, 1),
    updatedAt: new Date(2026, 0, 1),
    ...overrides,
  }
}

function role(overrides: Partial<Role> = {}): Role {
  return {
    _id: new ObjectId(),
    name: 'custom',
    description: '',
    isActive: true,
    isSystem: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  }
}

describe('RbacService', () => {
  let roles: MockRepo
  let perms: FakePermissions
  let users: MockUsers
  let service: RbacService

  const build = (profile: string | null = null): void => {
    users = mockUsers(profile)
    const store = new RolePermissionStore(
      perms as unknown as MongoRepository<Permission>,
      roles as unknown as MongoRepository<Role>
    )
    service = new RbacService(
      roles as unknown as MongoRepository<Role>,
      store,
      users as unknown as MongoRepository<User>
    )
  }

  /** Dựng một role và cấp quyền cho nó trong collection `permissions`. */
  const grant = (
    r: Role,
    ...list: Array<[action: string, subject: string, allowed?: boolean]>
  ): Role => {
    for (const [action, subject, allowed] of list) {
      perms.rows.push(permRow(r._id.toString(), action, subject, allowed))
    }
    return r
  }

  beforeEach(() => {
    roles = mockRepo()
    perms = new FakePermissions()
    build()
  })

  describe('default roles', () => {
    it('cover exactly the roles used by RolesGuard / @Roles', () => {
      expect(DEFAULT_ROLES.map(r => r.name).sort()).toEqual([
        'admin',
        'landlord',
        'staff',
        'tenant',
      ])
    })
  })

  describe('seedDefaults', () => {
    it('creates every missing role with its permissions as separate records', async () => {
      roles.findOne.mockResolvedValue(null)

      const created = await service.seedDefaults()

      expect(created).toEqual(DEFAULT_ROLES.map(r => r.name))
      expect(roles.save).toHaveBeenCalledTimes(DEFAULT_ROLES.length)
      expect(roles.save).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'admin', isSystem: true })
      )
      expect(roles.save.mock.calls[0]?.[0]).not.toHaveProperty('permissions')
      const adminDefault = DEFAULT_ROLES.find(r => r.name === 'admin')
      const adminId = (roles.save.mock.calls[0] as [Role])[0]._id.toString()
      const adminRows = perms.forRole(adminId)
      expect(adminRows).toHaveLength(adminDefault?.permissions.length ?? -1)
      expect(adminRows[0]?._id).toBeInstanceOf(ObjectId)
      expect(adminRows[0]).toMatchObject({
        action: 'manage',
        subject: 'all',
        allowed: true,
      })
    })

    it('writes the permissions before the role so a failure never leaves a role without permissions', async () => {
      roles.findOne.mockResolvedValue(null)
      roles.save.mockRejectedValue(new Error('mongo down'))

      await expect(service.seedDefaults()).rejects.toThrow('mongo down')

      const insertAt = perms.insertMany.mock.invocationCallOrder[0] ?? Infinity
      const saveAt = roles.save.mock.invocationCallOrder[0] ?? -Infinity
      expect(insertAt).toBeLessThan(saveAt)
    })

    it('is idempotent: existing roles are left untouched', async () => {
      roles.findOne.mockResolvedValue(role({ name: 'admin' }))

      const created = await service.seedDefaults()

      expect(created).toEqual([])
      expect(roles.save).not.toHaveBeenCalled()
      expect(perms.insertMany).not.toHaveBeenCalled()
      expect(roles.updateOne).not.toHaveBeenCalled()
    })

    it('does not recreate a permission the admin removed after the first start', async () => {
      roles.findOne.mockResolvedValue(role({ name: 'staff', isSystem: true }))
      await service.seedDefaults()
      expect(perms.rows).toHaveLength(0)
    })

    it('onModuleInit swallows DB errors', async () => {
      roles.findOne.mockRejectedValue(new Error('mongo down'))
      await expect(service.onModuleInit()).resolves.toBeUndefined()
    })
  })

  describe('permission index', () => {
    it('is unique on (roleId, action, subject) and named like the 019 rollback index', () => {
      const index = getMetadataArgsStorage().indices.find(
        i => i.target === Permission
      )
      expect(index?.unique).toBe(true)
      expect(index?.name).toBe(PERMISSION_UNIQUE_INDEX_NAME)
      expect(index?.name).toBe('roleId_1_action_1_subject_1')
      expect(index?.columns).toEqual(['roleId', 'action', 'subject'])
    })
  })

  describe('roles', () => {
    it('rejects a duplicate role name', async () => {
      roles.countBy.mockResolvedValue(1)
      await expect(service.createRole({ name: 'admin' })).rejects.toThrow(
        ConflictException
      )
      // Mongo: filter thô qua countBy, không bọc trong { where }
      expect(roles.countBy).toHaveBeenCalledWith({ name: 'admin' })
      expect(roles.save).not.toHaveBeenCalled()
    })

    it('allows a role name that no existing role uses', async () => {
      roles.countBy.mockResolvedValue(0)
      await expect(
        service.createRole({ name: 'brand-new' })
      ).resolves.toBeDefined()
      expect(roles.countBy).toHaveBeenCalledWith({ name: 'brand-new' })
    })

    it('creates a non-system role with no permissions and no permissions field', async () => {
      const result = await service.createRole({ name: 'auditor' })
      expect(roles.save).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'auditor', isSystem: false })
      )
      expect(roles.save.mock.calls[0]?.[0]).not.toHaveProperty('permissions')
      expect(result).not.toHaveProperty('permissions')
      expect(perms.insertMany).not.toHaveBeenCalled()
    })

    it('throws NotFound for an invalid or missing id', async () => {
      await expect(service.getRole('not-an-id')).rejects.toThrow(
        NotFoundException
      )
      roles.findOne.mockResolvedValue(null)
      await expect(service.getRole(new ObjectId().toString())).rejects.toThrow(
        NotFoundException
      )
    })

    it('getRole and listRoles return role fields without any permission list', async () => {
      const r = role()
      roles.findOne.mockResolvedValue(r)
      roles.find.mockResolvedValue([r])

      const one = await service.getRole(r._id.toString())
      const all = await service.listRoles()

      expect(one).not.toHaveProperty('permissions')
      expect(all[0]).not.toHaveProperty('permissions')
      expect(all[0]?.name).toBe('custom')
      expect(perms.find).not.toHaveBeenCalled()
    })

    it('refuses to rename or delete a system role', async () => {
      const sys = role({ name: 'admin', isSystem: true })
      roles.findOne.mockResolvedValue(sys)
      const id = sys._id.toString()
      grant(sys, ['manage', 'all'])

      await expect(service.updateRole(id, { name: 'root' })).rejects.toThrow(
        BadRequestException
      )
      await expect(service.deleteRole(id)).rejects.toThrow(BadRequestException)
      expect(roles.delete).not.toHaveBeenCalled()
      expect(roles.updateOne).not.toHaveBeenCalled()
      expect(perms.forRole(id)).toHaveLength(1)
    })

    it('deleting a custom role removes the role first, then its permissions', async () => {
      const custom = role()
      const other = role({ name: 'other' })
      grant(custom, ['read', 'User'], ['read', 'Kyc'])
      grant(other, ['read', 'User'])
      roles.findOne.mockResolvedValue(custom)

      await expect(service.deleteRole(custom._id.toString())).resolves.toEqual({
        deleted: true,
      })

      expect(roles.delete).toHaveBeenCalledWith(custom._id)
      expect(perms.forRole(custom._id.toString())).toHaveLength(0)
      expect(perms.forRole(other._id.toString())).toHaveLength(1)
      const deleteRoleAt = roles.delete.mock.invocationCallOrder[0] ?? Infinity
      const deletePermsAt =
        perms.deleteMany.mock.invocationCallOrder[0] ?? -Infinity
      expect(deleteRoleAt).toBeLessThan(deletePermsAt)
    })

    it('updateRole writes only scalar fields with updateOne and never touches permissions', async () => {
      const custom = role()
      grant(custom, ['read', 'User'])
      roles.findOne.mockResolvedValue(custom)

      const result = await service.updateRole(custom._id.toString(), {
        description: 'mới',
        isActive: false,
      })

      expect(roles.save).not.toHaveBeenCalled()
      expect(roles.updateOne).toHaveBeenCalledTimes(1)
      const [filter, update] = roles.updateOne.mock.calls[0] as [
        Record<string, unknown>,
        { $set: Record<string, unknown> },
      ]
      expect(filter).toEqual({ _id: custom._id })
      expect(update.$set).toEqual(
        expect.objectContaining({ description: 'mới', isActive: false })
      )
      expect(update.$set).not.toHaveProperty('permissions')
      expect(perms.bulkWrite).not.toHaveBeenCalled()
      expect(perms.deleteMany).not.toHaveBeenCalled()
      expect(result).toMatchObject({ name: 'custom', description: 'mới' })
    })

    it('updateRole renames a custom role after checking name availability', async () => {
      const custom = role()
      roles.findOne.mockResolvedValue(custom)
      roles.countBy.mockResolvedValue(1)

      await expect(
        service.updateRole(custom._id.toString(), { name: 'taken' })
      ).rejects.toThrow(ConflictException)
      expect(roles.updateOne).not.toHaveBeenCalled()
    })
  })

  describe('getPermissions', () => {
    it('returns the role permission records in the legacy shape with roleId', async () => {
      const r = role()
      const id = r._id.toString()
      const first = permRow(id, 'read', 'User')
      const second = permRow(id, 'manage', 'Booking', false)
      perms.rows.push(first, second, permRow('someone-else', 'read', 'Kyc'))
      roles.findOne.mockResolvedValue(r)

      const result = await service.getPermissions(id)

      expect(result).toEqual([
        {
          _id: second._id,
          roleId: id,
          action: 'manage',
          subject: 'Booking',
          allowed: false,
          createdAt: second.createdAt,
          updatedAt: second.updatedAt,
        },
        {
          _id: first._id,
          roleId: id,
          action: 'read',
          subject: 'User',
          allowed: true,
          createdAt: first.createdAt,
          updatedAt: first.updatedAt,
        },
      ])
    })

    it('returns [] for a role without permissions and NotFound for a missing role', async () => {
      const r = role()
      roles.findOne.mockResolvedValue(r)
      await expect(service.getPermissions(r._id.toString())).resolves.toEqual(
        []
      )

      roles.findOne.mockResolvedValue(null)
      await expect(
        service.getPermissions(new ObjectId().toString())
      ).rejects.toThrow(NotFoundException)
    })
  })

  describe('setPermissions', () => {
    const input = (
      action: string,
      subject: string,
      allowed: boolean
    ): { action: never; subject: never; allowed: boolean } => ({
      action: action as never,
      subject: subject as never,
      allowed,
    })

    it('rejects unknown action or subject and writes nothing', async () => {
      const r = role()
      roles.findOne.mockResolvedValue(r)
      const id = r._id.toString()

      await expect(
        service.setPermissions(id, [input('fly', 'all', true)])
      ).rejects.toThrow(BadRequestException)
      await expect(
        service.setPermissions(id, [input('read', 'Nope', true)])
      ).rejects.toThrow(BadRequestException)
      expect(perms.bulkWrite).not.toHaveBeenCalled()
      expect(perms.deleteMany).not.toHaveBeenCalled()
      expect(roles.updateOne).not.toHaveBeenCalled()
    })

    it('replaces the permissions of the role only and de-duplicates action+subject', async () => {
      const r = role()
      const other = role({ name: 'other' })
      grant(other, ['read', 'User'])
      roles.findOne.mockResolvedValue(r)
      const id = r._id.toString()

      const result = await service.setPermissions(id, [
        input('read', 'User', true),
        input('read', 'User', false),
        input('manage', 'Booking', true),
      ])

      expect(perms.forRole(id)).toHaveLength(2)
      expect(
        result.map(p => [p.action, p.subject, p.allowed, p.roleId])
      ).toEqual([
        ['manage', 'Booking', true, id],
        ['read', 'User', false, id],
      ])
      expect(perms.forRole(other._id.toString())).toHaveLength(1)
    })

    it('keeps _id and createdAt of a kept permission and drops the others', async () => {
      const r = role()
      const id = r._id.toString()
      const kept = permRow(id, 'read', 'User', true)
      const gone = permRow(id, 'delete', 'Kyc', true)
      const keptCreatedAt = kept.createdAt
      const keptUpdatedAt = kept.updatedAt.getTime()
      perms.rows.push(kept, gone)
      roles.findOne.mockResolvedValue(r)

      const result = await service.setPermissions(id, [
        input('read', 'User', false),
        input('create', 'Apartment', true),
      ])

      expect(result).toHaveLength(2)
      const survivor = result.find(p => p.subject === 'User')
      expect(survivor?._id.equals(kept._id)).toBe(true)
      expect(survivor?.createdAt).toEqual(keptCreatedAt)
      expect(survivor?.allowed).toBe(false)
      expect(survivor?.updatedAt.getTime()).toBeGreaterThan(keptUpdatedAt)
      expect(perms.forRole(id).some(p => p._id.equals(gone._id))).toBe(false)
    })

    it('clears all permissions when given an empty list', async () => {
      const r = role()
      grant(r, ['read', 'User'])
      roles.findOne.mockResolvedValue(r)

      await expect(
        service.setPermissions(r._id.toString(), [])
      ).resolves.toEqual([])
      expect(perms.bulkWrite).not.toHaveBeenCalled()
      expect(perms.deleteMany).toHaveBeenCalledWith({
        roleId: r._id.toString(),
      })
      expect(perms.forRole(r._id.toString())).toHaveLength(0)
    })

    it('caps the stored list at actions x subjects even with duplicated input', async () => {
      const r = role()
      roles.findOne.mockResolvedValue(r)
      const all = RBAC_ACTIONS.flatMap(action =>
        RBAC_SUBJECTS.map(subject => ({ action, subject, allowed: true }))
      )

      await service.setPermissions(r._id.toString(), [...all, ...all])

      expect(perms.forRole(r._id.toString())).toHaveLength(MAX_ROLE_PERMISSIONS)
      expect(MAX_ROLE_PERMISSIONS).toBe(
        RBAC_ACTIONS.length * RBAC_SUBJECTS.length
      )
    })

    it('throws NotFound for a missing role and writes nothing', async () => {
      roles.findOne.mockResolvedValue(null)

      await expect(
        service.setPermissions(new ObjectId().toString(), [
          input('read', 'User', true),
        ])
      ).rejects.toThrow(NotFoundException)
      expect(perms.bulkWrite).not.toHaveBeenCalled()
      expect(perms.deleteMany).not.toHaveBeenCalled()
    })

    it('writes the new permissions before removing the extra ones', async () => {
      const r = role()
      grant(r, ['delete', 'Kyc'])
      roles.findOne.mockResolvedValue(r)

      await service.setPermissions(r._id.toString(), [
        input('read', 'User', true),
      ])

      const upsertAt = perms.bulkWrite.mock.invocationCallOrder[0] ?? Infinity
      const pruneAt = perms.deleteMany.mock.invocationCallOrder[0] ?? -Infinity
      expect(upsertAt).toBeLessThan(pruneAt)
    })

    it('keeps the new permissions when the removal is interrupted, and a retry converges', async () => {
      const r = role()
      const id = r._id.toString()
      grant(r, ['delete', 'Kyc'], ['read', 'User', true])
      roles.findOne.mockResolvedValue(r)
      perms.deleteMany.mockRejectedValueOnce(new Error('mongo down'))
      const next = [
        input('read', 'User', false),
        input('create', 'Booking', true),
      ]

      await expect(service.setPermissions(id, next)).rejects.toThrow(
        'mongo down'
      )
      const keys = perms.forRole(id).map(p => `${p.action}:${p.subject}`)
      expect(keys).toEqual(
        expect.arrayContaining(['read:User', 'create:Booking'])
      )

      await service.setPermissions(id, next)
      expect(
        perms
          .forRole(id)
          .map(p => `${p.action}:${p.subject}`)
          .sort()
      ).toEqual(['create:Booking', 'read:User'])
    })

    it('unsets a leftover embedded permissions array so an empty list stays empty', async () => {
      const r = role()
      roles.findOne.mockResolvedValue(r)

      await service.setPermissions(r._id.toString(), [])

      expect(roles.updateOne).toHaveBeenCalledWith(
        { _id: r._id },
        { $unset: { permissions: '' } }
      )
    })
  })

  describe('effective permissions by role', () => {
    const withRoles = (...list: Role[]): void => {
      roles.find.mockResolvedValue(list)
    }

    it('allows everything when the role has no matching entry (legacy behaviour)', async () => {
      withRoles(role({ name: 'staff' }))
      await expect(
        service.roleCan(['staff'], 'update', 'Apartment')
      ).resolves.toBe(true)
    })

    it('blocks what the admin switched off, and nothing else', async () => {
      withRoles(grant(role({ name: 'staff' }), ['approve', 'Kyc', false]))
      await expect(service.roleCan(['staff'], 'approve', 'Kyc')).resolves.toBe(
        false
      )
      await expect(service.roleCan(['staff'], 'read', 'Kyc')).resolves.toBe(
        true
      )
    })

    it('keeps each role independent: tenant, landlord and staff have their own switches', async () => {
      withRoles(
        grant(role({ name: 'tenant' }), ['create', 'Booking', false]),
        grant(role({ name: 'landlord' }), ['create', 'Apartment', false]),
        role({ name: 'staff' })
      )
      await expect(
        service.roleCan(['tenant'], 'create', 'Booking')
      ).resolves.toBe(false)
      await expect(
        service.roleCan(['landlord'], 'create', 'Booking')
      ).resolves.toBe(true)
      await expect(
        service.roleCan(['landlord'], 'create', 'Apartment')
      ).resolves.toBe(false)
      await expect(
        service.roleCan(['staff'], 'create', 'Apartment')
      ).resolves.toBe(true)
    })

    it('a user holding several roles is allowed when any of them allows (route without an audience)', async () => {
      withRoles(
        grant(role({ name: 'tenant' }), ['create', 'Booking', false]),
        role({ name: 'landlord' })
      )
      await expect(
        service.roleCan(['tenant', 'landlord'], 'create', 'Booking')
      ).resolves.toBe(true)
    })

    it('roles the matrix does not manage are not restricted', async () => {
      withRoles(grant(role({ name: 'staff' }), ['read', 'Kyc', false]))
      await expect(
        service.roleCan(['somebody-else'], 'read', 'Kyc')
      ).resolves.toBe(true)
      await expect(service.roleCan([], 'read', 'Kyc')).resolves.toBe(true)
    })

    it('matches role names case-insensitively', async () => {
      withRoles(grant(role({ name: 'staff' }), ['read', 'Kyc', false]))
      await expect(service.roleCan(['STAFF'], 'read', 'Kyc')).resolves.toBe(
        false
      )
    })

    it('reads the database once within the cache window, for all managed roles', async () => {
      withRoles(role({ name: 'staff' }))
      await service.roleCan(['staff'], 'read', 'Kyc')
      await service.roleCan(['tenant'], 'read', 'Apartment')
      expect(roles.find).toHaveBeenCalledTimes(1)
      expect(perms.find).toHaveBeenCalledTimes(1)
    })

    it('loads the permissions of all relevant roles in one query', async () => {
      const staff = grant(role({ name: 'staff' }), ['approve', 'Kyc', false])
      const ignored = grant(role({ name: 'not-managed' }), ['read', 'Kyc'])
      withRoles(staff, ignored)

      await service.roleCan(['staff'], 'read', 'Kyc')

      expect(perms.find).toHaveBeenCalledTimes(1)
      const [opts] = perms.find.mock.calls[0] as [
        { where: { roleId: { $in: string[] } } },
      ]
      expect(opts.where.roleId.$in).toEqual([staff._id.toString()])
    })

    it('applies a saved change immediately on this instance (cache dropped)', async () => {
      const staff = role({ name: 'staff' })
      withRoles(staff)
      roles.findOne.mockResolvedValue(staff)
      await expect(
        service.roleCan(['staff'], 'delete', 'CommunityPost')
      ).resolves.toBe(true)
      await service.setPermissions(staff._id.toString(), [
        { action: 'delete', subject: 'CommunityPost', allowed: false },
      ])
      await expect(
        service.roleCan(['staff'], 'delete', 'CommunityPost')
      ).resolves.toBe(false)
    })

    it('keeps serving the last known policy when the database fails', async () => {
      withRoles(grant(role({ name: 'staff' }), ['approve', 'Kyc', false]))
      await service.roleCan(['staff'], 'read', 'Kyc')
      jest.useFakeTimers()
      jest.setSystemTime(Date.now() + 60_000)
      roles.find.mockRejectedValue(new Error('db down'))
      await expect(service.roleCan(['staff'], 'approve', 'Kyc')).resolves.toBe(
        false
      )
      jest.useRealTimers()
    })

    it('effectivePermissions: admin gets everything, others see what is switched off', async () => {
      withRoles(grant(role({ name: 'staff' }), ['approve', 'Kyc', false]))
      const admin = await service.effectivePermissions(['admin'], true)
      const staff = await service.effectivePermissions(['staff'], false)
      expect(Object.values(admin).every(Boolean)).toBe(true)
      expect(staff['approve:Kyc']).toBe(false)
      expect(staff['read:Kyc']).toBe(true)
      expect(staff['read:CommunityPost']).toBe(true)
      expect(Object.keys(staff).some(k => k.endsWith(':all'))).toBe(false)
    })
  })

  describe('audience of the route (several roles in one account)', () => {
    const DUAL = ['tenant', 'landlord']

    it('a switch-off on landlord holds for a landlord-only route even though tenant has no entry', async () => {
      roles.find.mockResolvedValue([
        role({ name: 'tenant' }),
        grant(role({ name: 'landlord' }), ['create', 'Apartment', false]),
      ])
      await expect(
        service.roleCan(DUAL, 'create', 'Apartment', undefined, ['landlord'])
      ).resolves.toBe(false)
    })

    it('a switch-off on tenant holds for a tenant-only route', async () => {
      roles.find.mockResolvedValue([
        grant(role({ name: 'tenant' }), ['create', 'Booking', false]),
        role({ name: 'landlord' }),
      ])
      await expect(
        service.roleCan(DUAL, 'create', 'Booking', undefined, ['tenant'])
      ).resolves.toBe(false)
    })

    it('a route without an audience still allows when any role allows', async () => {
      roles.find.mockResolvedValue([
        grant(role({ name: 'tenant' }), ['create', 'Booking', false]),
        role({ name: 'landlord' }),
      ])
      await expect(service.roleCan(DUAL, 'create', 'Booking')).resolves.toBe(
        true
      )
    })

    it('a shared route needs only one of its audience roles to allow', async () => {
      roles.find.mockResolvedValue([
        grant(role({ name: 'tenant' }), ['read', 'Contract', false]),
        role({ name: 'landlord' }),
      ])
      await expect(
        service.roleCan(DUAL, 'read', 'Contract', undefined, [
          'tenant',
          'landlord',
        ])
      ).resolves.toBe(true)
    })

    it('staff on a landlord-only route is judged by the staff table', async () => {
      roles.find.mockResolvedValue([
        grant(role({ name: 'staff' }), ['create', 'Apartment', false]),
        role({ name: 'landlord' }),
      ])
      await expect(
        service.roleCan(['staff'], 'create', 'Apartment', undefined, [
          'landlord',
        ])
      ).resolves.toBe(false)
    })

    describe('custom role replaces only its base role', () => {
      const CUSTOM_ID = new ObjectId()
      const CUSTOM_USER = new ObjectId().toString()
      const setup = (): void => {
        build(CUSTOM_ID.toString())
        roles.find.mockResolvedValue([
          grant(role({ name: 'tenant' }), ['create', 'Booking', false]),
          role({ name: 'landlord' }),
          grant(
            role({
              _id: CUSTOM_ID,
              name: 'landlord-lite',
              baseRole: 'landlord',
            }),
            ['create', 'Apartment', false]
          ),
        ])
      }

      it('applies the custom table on a landlord route', async () => {
        setup()
        await expect(
          service.roleCan(DUAL, 'create', 'Apartment', CUSTOM_USER, [
            'landlord',
          ])
        ).resolves.toBe(false)
      })

      it('keeps the tenant table on a tenant route', async () => {
        setup()
        await expect(
          service.roleCan(DUAL, 'create', 'Booking', CUSTOM_USER, ['tenant'])
        ).resolves.toBe(false)
        await expect(
          service.roleCan(DUAL, 'read', 'Apartment', CUSTOM_USER, ['tenant'])
        ).resolves.toBe(true)
      })

      it('does not let the custom table leak onto the tenant route', async () => {
        setup()
        await expect(
          service.roleCan(DUAL, 'create', 'Apartment', CUSTOM_USER, ['tenant'])
        ).resolves.toBe(true)
      })
    })

    it('effectivePermissions follows the operation table of each role', async () => {
      roles.find.mockResolvedValue([
        role({ name: 'tenant' }),
        grant(role({ name: 'landlord' }), ['create', 'Apartment', false]),
      ])
      const schema = {
        tenant: [{ subject: 'Booking', actions: ['create'] }],
        landlord: [{ subject: 'Apartment', actions: ['create'] }],
        staff: [],
      } as never
      const dual = await service.effectivePermissions(
        DUAL,
        false,
        undefined,
        schema
      )
      expect(dual['create:Apartment']).toBe(false)
      expect(dual['create:Booking']).toBe(true)
      const legacy = await service.effectivePermissions(DUAL, false)
      expect(legacy['create:Apartment']).toBe(true)
    })
  })

  describe('embedded permissions that were not migrated yet', () => {
    const legacyOf = (
      r: Role,
      action: string,
      subject: string,
      allowed: boolean
    ): LegacyDoc => ({
      _id: r._id,
      permissions: [permRow(r._id.toString(), action, subject, allowed)],
    })

    const serveLegacy = (...docs: LegacyDoc[]): void => {
      roles.aggregate.mockReturnValue({
        toArray: (): Promise<unknown[]> => Promise.resolve(docs),
      })
    }

    it('keeps denying what an embedded rule denies and logs a warning', async () => {
      const warn = jest
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined)
      const staff = role({ name: 'staff' })
      roles.find.mockResolvedValue([staff])
      serveLegacy(legacyOf(staff, 'delete', 'Kyc', false))

      await expect(service.roleCan(['staff'], 'delete', 'Kyc')).resolves.toBe(
        false
      )
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('019'))
      warn.mockRestore()
    })

    it('prefers the permission records once the role has some', async () => {
      const staff = grant(role({ name: 'staff' }), ['delete', 'Kyc', true])
      roles.find.mockResolvedValue([staff])
      serveLegacy(legacyOf(staff, 'delete', 'Kyc', false))

      await expect(service.roleCan(['staff'], 'delete', 'Kyc')).resolves.toBe(
        true
      )
      expect(roles.aggregate).not.toHaveBeenCalled()
    })

    it('getPermissions falls back to the embedded array in the legacy shape', async () => {
      const r = role()
      roles.findOne.mockResolvedValue(r)
      const doc = legacyOf(r, 'read', 'User', true)
      serveLegacy(doc)

      const result = await service.getPermissions(r._id.toString())

      expect(result).toEqual([
        expect.objectContaining({
          _id: doc.permissions[0]?._id,
          roleId: r._id.toString(),
          action: 'read',
          subject: 'User',
        }),
      ])
    })

    it('ignores an embedded array that is empty', async () => {
      const staff = role({ name: 'staff' })
      roles.find.mockResolvedValue([staff])
      serveLegacy({ _id: staff._id, permissions: [] })

      await expect(service.roleCan(['staff'], 'delete', 'Kyc')).resolves.toBe(
        true
      )
    })
  })

  describe('custom roles', () => {
    const staffBase = (): Role =>
      grant(role({ name: 'staff', isSystem: true }), ['approve', 'Kyc', false])

    it('creates a custom role by copying the base role permissions, writing them first', async () => {
      roles.findOne.mockResolvedValue(staffBase())
      roles.countBy.mockResolvedValue(0)

      const out = await service.createRole({
        name: 'kyc-reviewer',
        label: 'Nhân viên KYC',
        baseRole: 'staff',
      })

      const [created] = roles.create.mock.calls[0] as [Partial<Role>]
      expect(created).toMatchObject({
        name: 'kyc-reviewer',
        label: 'Nhân viên KYC',
        baseRole: 'staff',
        isSystem: false,
        isActive: true,
      })
      expect(created).not.toHaveProperty('permissions')
      const copied = perms.forRole(String(created._id))
      expect(copied).toHaveLength(1)
      expect(copied[0]).toMatchObject({
        action: 'approve',
        subject: 'Kyc',
        allowed: false,
      })
      expect(out.name).toBe('kyc-reviewer')
      expect(out).not.toHaveProperty('permissions')
      const insertAt = perms.insertMany.mock.invocationCallOrder[0] ?? Infinity
      const saveAt = roles.save.mock.invocationCallOrder[0] ?? -Infinity
      expect(insertAt).toBeLessThan(saveAt)
    })

    it('does not change the base role when the custom role permissions are edited later', async () => {
      const base = staffBase()
      roles.findOne.mockResolvedValue(base)
      const out = await service.createRole({
        name: 'kyc-reviewer',
        baseRole: 'staff',
      })
      roles.findOne.mockResolvedValue(out)

      await service.setPermissions(out._id.toString(), [])

      expect(perms.forRole(base._id.toString())).toHaveLength(1)
      expect(perms.forRole(out._id.toString())).toHaveLength(0)
    })

    it.each(['Admin', 'ab', 'staff', 'admin', '9abc', 'has space', 'me'])(
      'rejects the role code %s',
      async name => {
        await expect(
          service.createRole({ name, baseRole: 'staff' })
        ).rejects.toThrow(BadRequestException)
      }
    )

    it('rejects a duplicate code', async () => {
      roles.countBy.mockResolvedValue(1)
      await expect(
        service.createRole({ name: 'kyc-reviewer', baseRole: 'staff' })
      ).rejects.toThrow(ConflictException)
    })

    it('keeps the plain role creation unchanged when there is no base role', async () => {
      roles.countBy.mockResolvedValue(0)
      await service.createRole({ name: 'Auditor' })
      expect(roles.create).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Auditor', isSystem: false })
      )
    })

    it('does not allow renaming a custom role (users reference its code)', async () => {
      const custom = role({ name: 'kyc-reviewer', baseRole: 'staff' })
      roles.findOne.mockResolvedValue(custom)
      await expect(
        service.updateRole(custom._id.toString(), { name: 'other-name' })
      ).rejects.toThrow(BadRequestException)
      await expect(
        service.updateRole(custom._id.toString(), { label: 'Tên mới' })
      ).resolves.toMatchObject({ label: 'Tên mới' })
    })

    it('deleting a custom role sends its users back to the base role permissions', async () => {
      const custom = role({ name: 'kyc-reviewer', baseRole: 'staff' })
      roles.findOne.mockResolvedValue(custom)
      await service.deleteRole(custom._id.toString())
      expect(users.updateMany).toHaveBeenCalledWith(
        { roleId: custom._id.toString() },
        { $set: { roleId: null } }
      )
    })

    it('assigns users, un-assigns the rest, and requires the matching base role', async () => {
      const custom = role({ name: 'kyc-reviewer', baseRole: 'staff' })
      roles.findOne.mockResolvedValue(custom)
      const a = new ObjectId()
      users.countBy.mockResolvedValue(1)
      users.updateMany
        .mockResolvedValueOnce({ modifiedCount: 2 })
        .mockResolvedValueOnce({ modifiedCount: 1 })

      const out = await service.setRoleUsers(custom._id.toString(), [
        a.toString(),
        a.toString(),
      ])

      expect(users.countBy).toHaveBeenCalledWith({
        _id: { $in: [a] },
        roles: 'staff',
      })
      expect(users.updateMany).toHaveBeenNthCalledWith(
        1,
        { roleId: custom._id.toString(), _id: { $nin: [a] } },
        { $set: { roleId: null } }
      )
      expect(users.updateMany).toHaveBeenNthCalledWith(
        2,
        { _id: { $in: [a] } },
        { $set: { roleId: custom._id.toString() } }
      )
      expect(out).toEqual({ assigned: 1, removed: 2 })
    })

    it('rejects users whose base role does not match, bad ids, and non-custom roles', async () => {
      const custom = role({ name: 'kyc-reviewer', baseRole: 'staff' })
      roles.findOne.mockResolvedValue(custom)
      users.countBy.mockResolvedValue(0)
      await expect(
        service.setRoleUsers(custom._id.toString(), [new ObjectId().toString()])
      ).rejects.toThrow(BadRequestException)
      await expect(
        service.setRoleUsers(custom._id.toString(), ['not-an-id'])
      ).rejects.toThrow(BadRequestException)
      expect(users.updateMany).not.toHaveBeenCalled()

      roles.findOne.mockResolvedValue(role({ name: 'staff', isSystem: true }))
      await expect(
        service.setRoleUsers(new ObjectId().toString(), [])
      ).rejects.toThrow(BadRequestException)
    })

    it('clearing the list un-assigns everyone without a write for assignment', async () => {
      const custom = role({ name: 'kyc-reviewer', baseRole: 'staff' })
      roles.findOne.mockResolvedValue(custom)
      users.updateMany.mockResolvedValue({ modifiedCount: 3 })
      const out = await service.setRoleUsers(custom._id.toString(), [])
      expect(users.updateMany).toHaveBeenCalledTimes(1)
      expect(out).toEqual({ assigned: 0, removed: 3 })
    })

    describe('permissions of a user holding a custom role', () => {
      const UID1 = new ObjectId().toString()
      const UID2 = new ObjectId().toString()
      const UID3 = new ObjectId().toString()
      const UID4 = new ObjectId().toString()
      const UID5 = new ObjectId().toString()
      const KYC_ROLE_ID = new ObjectId()

      const setup = (profile: string | null): void => {
        build(profile)
        roles.find.mockResolvedValue([
          grant(role({ name: 'staff', isSystem: true }), [
            'approve',
            'Kyc',
            true,
          ]),
          grant(
            role({ _id: KYC_ROLE_ID, name: 'kyc-reviewer', baseRole: 'staff' }),
            ['approve', 'Apartment', false]
          ),
        ])
      }

      it('uses the custom role table instead of the base role', async () => {
        setup(KYC_ROLE_ID.toString())
        await expect(
          service.roleCan(['staff'], 'approve', 'Apartment', UID1)
        ).resolves.toBe(false)
        await expect(
          service.roleCan(['staff'], 'read', 'Apartment', UID1)
        ).resolves.toBe(true)
      })

      it('uses the base role table for a user without a custom role', async () => {
        setup(null)
        await expect(
          service.roleCan(['staff'], 'approve', 'Apartment', UID2)
        ).resolves.toBe(true)
      })

      it('ignores a custom role whose base role does not match the user, or that is switched off', async () => {
        setup(KYC_ROLE_ID.toString())
        await expect(
          service.roleCan(['tenant'], 'approve', 'Apartment', UID3)
        ).resolves.toBe(true)

        build(KYC_ROLE_ID.toString())
        roles.find.mockResolvedValue([
          role({ name: 'staff', isSystem: true }),
          grant(
            role({
              _id: KYC_ROLE_ID,
              name: 'kyc-reviewer',
              baseRole: 'staff',
              isActive: false,
            }),
            ['approve', 'Apartment', false]
          ),
        ])
        await expect(
          service.roleCan(['staff'], 'approve', 'Apartment', UID4)
        ).resolves.toBe(true)
      })

      it('does not look the profile up when there is no user id', async () => {
        setup(KYC_ROLE_ID.toString())
        await service.roleCan(['staff'], 'read', 'Kyc')
        expect(users.aggregate).not.toHaveBeenCalled()
      })

      it('caches the profile per user within the window', async () => {
        setup(KYC_ROLE_ID.toString())
        const id = UID5
        await service.roleCan(['staff'], 'read', 'Kyc', id)
        await service.roleCan(['staff'], 'read', 'Apartment', id)
        expect(users.aggregate).toHaveBeenCalledTimes(1)
      })
    })
  })
})
