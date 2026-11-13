import { resolveRouteAudience } from './permission-audience'

describe('resolveRouteAudience', () => {
  it('prefers the handler @Roles over the class @Roles and the audience', () => {
    expect(
      resolveRouteAudience(['landlord'], ['tenant'], { audience: ['staff'] })
    ).toEqual(['landlord'])
  })

  it('falls back to the class @Roles, then to the audience', () => {
    expect(
      resolveRouteAudience(undefined, ['tenant'], { audience: ['staff'] })
    ).toEqual(['tenant'])
    expect(
      resolveRouteAudience(undefined, undefined, { audience: ['staff'] })
    ).toEqual(['staff'])
  })

  it('returns undefined when the route declares nothing (every managed role)', () => {
    expect(resolveRouteAudience(undefined, undefined, {})).toBeUndefined()
  })

  it('lowercases names and drops roles the matrix does not manage', () => {
    expect(
      resolveRouteAudience(['LANDLORD', 'admin', 'Staff'], undefined, {})
    ).toEqual(['landlord', 'staff'])
  })

  it('returns an empty list for an admin-only route', () => {
    expect(resolveRouteAudience(['admin'], undefined, {})).toEqual([])
  })
})
