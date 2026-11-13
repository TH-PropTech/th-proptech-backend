import 'reflect-metadata'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { METHOD_METADATA } from '@nestjs/common/constants'
import { Reflector } from '@nestjs/core'
import { ObjectId } from 'mongodb'
import type { MongoRepository } from 'typeorm'
import { ROLES_KEY } from '../../../common/decorators/roles.decorator'
import type { User } from '../../users/schemas/user.schema'
import {
  MANAGED_ROLES,
  REQUIRE_PERMISSION_KEY,
  type ManagedRole,
  type PermissionAction,
  type PermissionSubject,
  type RequiredPermission,
} from '../rbac.constants'
import type { Permission, Role } from '../schemas/role.schema'
import { RbacService } from '../services/rbac.service'
import { RolePermissionStore } from '../services/role-permission.store'
import { resolveRouteAudience } from '../utils/permission-audience'
import {
  buildPermissionSchema,
  type PermissionSchema,
} from '../utils/permission-schema'
import { PermissionsGuard } from './permissions.guard'

/**
 * Kiểm thử hợp nhất trên TOÀN BỘ route thật gắn `@RequirePermission`: công tắc admin tắt trong ma
 * trận phải chặn đúng route sinh ra nó, với tài khoản một vai lẫn tài khoản hai vai.
 */
type Ctor = abstract new (...args: never[]) => unknown
type Cell = [PermissionAction, PermissionSubject]

interface Route {
  controller: Ctor
  handler: () => void
  required: RequiredPermission
}

function controllerFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) return controllerFiles(full)
    return entry.name.endsWith('.controller.ts') ? [full] : []
  })
}

async function loadControllers(): Promise<Ctor[]> {
  const files = controllerFiles(join(__dirname, '..', '..'))
  const loaded = await Promise.all(
    files.map(
      file =>
        import(pathToFileURL(file).href) as Promise<Record<string, unknown>>
    )
  )
  return loaded
    .flatMap(mod => Object.values(mod))
    .filter(
      (value): value is Ctor =>
        typeof value === 'function' &&
        Reflect.getMetadata('path', value) !== undefined
    )
}

function discoverRoutes(controllers: Ctor[]): Route[] {
  return controllers.flatMap(controller => {
    const proto = controller.prototype as Record<string, unknown>
    const classRequired = Reflect.getMetadata(
      REQUIRE_PERMISSION_KEY,
      controller
    ) as RequiredPermission | undefined
    return Object.getOwnPropertyNames(proto).flatMap(name => {
      const handler = proto[name]
      if (name === 'constructor' || typeof handler !== 'function') return []
      if (Reflect.getMetadata(METHOD_METADATA, handler) === undefined) {
        return []
      }
      const required =
        (Reflect.getMetadata(REQUIRE_PERMISSION_KEY, handler) as
          | RequiredPermission
          | undefined) ?? classRequired
      return required
        ? [{ controller, handler: handler as () => void, required }]
        : []
    })
  })
}

/** Kho quyền trong bộ nhớ, đọc theo `roleId` như `RolePermissionStore` cần. */
class MemoryPermissions {
  rows: Permission[] = []

  find = (opts: {
    where: { roleId: string | { $in: string[] } }
  }): Promise<Permission[]> => {
    const { roleId } = opts.where
    const ids = typeof roleId === 'string' ? [roleId] : roleId.$in
    return Promise.resolve(this.rows.filter(r => ids.includes(r.roleId)))
  }
}

function makeRole(name: string): Role {
  return {
    _id: new ObjectId(),
    name,
    description: '',
    isActive: true,
    isSystem: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  }
}

const ROLE_DOCS = Object.fromEntries(
  MANAGED_ROLES.map(r => [r, makeRole(r)])
) as Record<ManagedRole, Role>

function guardWith(off: Array<[ManagedRole, ...Cell]>): PermissionsGuard {
  const perms = new MemoryPermissions()
  for (const [role, action, subject] of off) {
    perms.rows.push({
      _id: new ObjectId(),
      roleId: ROLE_DOCS[role]._id.toString(),
      action,
      subject,
      allowed: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
  }
  const empty = (): { toArray: () => Promise<unknown[]> } => ({
    toArray: (): Promise<unknown[]> => Promise.resolve([]),
  })
  const roleRepo = {
    find: (): Promise<Role[]> => Promise.resolve(Object.values(ROLE_DOCS)),
    // Không có quyền nhúng cũ nào cần đọc lại.
    aggregate: empty,
  }
  const users = { aggregate: empty }
  const store = new RolePermissionStore(
    perms as unknown as MongoRepository<Permission>,
    roleRepo as unknown as MongoRepository<Role>
  )
  const rbac = new RbacService(
    roleRepo as unknown as MongoRepository<Role>,
    store,
    users as unknown as MongoRepository<User>
  )
  return new PermissionsGuard(new Reflector(), rbac)
}

async function run(
  guard: PermissionsGuard,
  route: Route,
  roles: string[]
): Promise<boolean> {
  const ctx = {
    getHandler: (): (() => void) => route.handler,
    getClass: (): Ctor => route.controller,
    switchToHttp: (): { getRequest: () => unknown } => ({
      getRequest: (): unknown => ({
        user: { _id: new ObjectId().toString(), roles },
      }),
    }),
  } as never
  try {
    return await guard.canActivate(ctx)
  } catch {
    return false
  }
}

describe('permission switches over every real @RequirePermission route', () => {
  let routes: Route[] = []
  let schema: PermissionSchema

  beforeAll(async () => {
    const controllers = await loadControllers()
    routes = discoverRoutes(controllers)
    schema = buildPermissionSchema(controllers)
  }, 120_000)

  const inSchema = (r: ManagedRole, [a, s]: Cell): boolean =>
    schema[r].some(row => row.subject === s && row.actions.includes(a))

  const audienceOf = (route: Route): ManagedRole[] =>
    resolveRouteAudience(
      Reflect.getMetadata(ROLES_KEY, route.handler) as string[] | undefined,
      Reflect.getMetadata(ROLES_KEY, route.controller) as string[] | undefined,
      route.required
    ) ?? [...MANAGED_ROLES]

  it('discovers the real routes', () => {
    expect(routes.length).toBeGreaterThan(50)
  })

  it('with every switch on, nobody is blocked', async () => {
    const guard = guardWith([])
    for (const route of routes) {
      for (const roles of [['tenant', 'landlord'], ['staff']]) {
        expect(await run(guard, route, roles)).toBe(true)
      }
    }
  })

  it.each([['tenant'], ['landlord'], ['staff']] as Array<[ManagedRole]>)(
    'switching a %s cell off blocks the routes of that cell for the matching account',
    async role => {
      const account = role === 'staff' ? ['staff'] : ['tenant', 'landlord']
      const cells = schema[role].flatMap(row =>
        row.actions.map(action => [action, row.subject] as Cell)
      )
      expect(cells.length).toBeGreaterThan(0)
      for (const cell of cells) {
        const guard = guardWith([[role, ...cell]])
        for (const route of routes) {
          const sameCell =
            route.required.action === cell[0] &&
            route.required.subject === cell[1]
          const audience = audienceOf(route)
          const heldRoles = account.filter(r =>
            audience.includes(r as ManagedRole)
          ) as ManagedRole[]
          // Route nào còn một vai khác của tài khoản phục vụ mà vai đó không bị tắt thì vẫn được.
          const scope =
            heldRoles.length > 0 ? heldRoles : (account as ManagedRole[])
          const onlyThisRoleServes = scope.every(r => r === role)
          const allowed = await run(guard, route, account)
          if (sameCell && onlyThisRoleServes) {
            expect(allowed, `${role} ${cell.join(':')} must block`).toBe(false)
          } else if (!sameCell) {
            expect(allowed, `${role} ${cell.join(':')} must not leak`).toBe(
              true
            )
          }
        }
      }
    },
    180_000
  )

  it('a landlord-only switch blocks the landlord route but not a tenant-only route of the same account', async () => {
    const landlordOnly = routes.find(
      r =>
        audienceOf(r).length === 1 &&
        audienceOf(r)[0] === 'landlord' &&
        !inSchema('tenant', [r.required.action, r.required.subject])
    )
    const tenantOnly = routes.find(
      r =>
        audienceOf(r).length === 1 &&
        audienceOf(r)[0] === 'tenant' &&
        !inSchema('landlord', [r.required.action, r.required.subject])
    )
    expect(landlordOnly).toBeDefined()
    expect(tenantOnly).toBeDefined()
    if (!landlordOnly || !tenantOnly) return
    const guard = guardWith([
      ['landlord', landlordOnly.required.action, landlordOnly.required.subject],
    ])
    const dual = ['tenant', 'landlord']
    expect(await run(guard, landlordOnly, dual)).toBe(false)
    expect(await run(guard, tenantOnly, dual)).toBe(true)
  })
})
