import 'reflect-metadata'
import { BookingsController } from '../../modules/bookings/controllers/bookings.controller'
import { SavedSearchesController } from '../../modules/properties/controllers/saved-searches.controller'
import { ROLES_KEY } from '../decorators/roles.decorator'

type Handler = (...args: never[]) => unknown
type ControllerClass = new (...args: never[]) => object

const prototypeOf = (controller: ControllerClass): Record<string, Handler> =>
  controller.prototype as Record<string, Handler>

/** Vai trò khai báo cho một route: ưu tiên phương thức, rồi tới controller (như RolesGuard). */
function declaredRoles(
  controller: ControllerClass,
  method: string
): string[] | undefined {
  const handler = prototypeOf(controller)[method] as Handler
  return (
    (Reflect.getMetadata(ROLES_KEY, handler) as string[] | undefined) ??
    (Reflect.getMetadata(ROLES_KEY, controller) as string[] | undefined)
  )
}

/** Tên các phương thức là route HTTP của controller. */
function routeMethods(controller: ControllerClass): string[] {
  const proto = prototypeOf(controller)
  return Object.getOwnPropertyNames(proto).filter(
    name =>
      name !== 'constructor' &&
      Reflect.hasMetadata('method', proto[name] as Handler)
  )
}

describe('route role gates after removing per-operation permissions', () => {
  it('gates every saved-search route to the tenant audience', () => {
    const methods = routeMethods(SavedSearchesController)
    expect(methods.length).toBeGreaterThan(0)
    for (const method of methods) {
      expect(declaredRoles(SavedSearchesController, method)).toEqual(['tenant'])
    }
  })

  it('keeps booking routes on their previous audience', () => {
    expect(declaredRoles(BookingsController, 'create')).toEqual(['tenant'])
    expect(declaredRoles(BookingsController, 'getMyBookings')).toEqual([
      'tenant',
    ])
    expect(declaredRoles(BookingsController, 'cancel')).toEqual(['tenant'])
    expect(declaredRoles(BookingsController, 'getLandlordBookings')).toEqual([
      'landlord',
    ])
    expect(declaredRoles(BookingsController, 'updateStatus')).toEqual([
      'landlord',
    ])
    expect(declaredRoles(BookingsController, 'findAll')).toEqual([
      'staff',
      'admin',
    ])
  })
})
