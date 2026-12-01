import {
  TERMINATION_GROUNDS,
  getTerminationGroundsForRole,
  isGroundAllowedForRole,
  getTerminationGround,
} from './termination-grounds'

describe('termination-grounds', () => {
  it('contains valid grounds and citations', () => {
    expect(TERMINATION_GROUNDS.length).toBe(10)
    for (const ground of TERMINATION_GROUNDS) {
      expect(ground.code).toBeDefined()
      expect(ground.citation).toBeDefined()
      expect(ground.description).toBeDefined()
      expect(ground.roles.length).toBeGreaterThan(0)
      expect(ground.modes.length).toBeGreaterThan(0)
    }
  })

  it('filters grounds for landlord', () => {
    const landlordGrounds = getTerminationGroundsForRole('landlord')
    const codes = landlordGrounds.map(g => g.code)

    expect(codes).toContain('MUTUAL')
    expect(codes).toContain('LNO_172_2_B')
    expect(codes).toContain('LNO_172_2_C')
    expect(codes).toContain('LNO_172_2_D')
    expect(codes).toContain('LNO_172_2_DD')
    expect(codes).toContain('LNO_172_2_E')
    // Điều 172.1: chủ nhà không được đơn phương chấm dứt ngoài các căn cứ 172.2
    expect(codes).not.toContain('NO_STATED_GROUND')
    expect(codes).not.toContain('LNO_172_3_A')
    expect(codes).not.toContain('LNO_172_3_B')
    expect(codes).not.toContain('LNO_172_3_C')
  })

  it('filters grounds for tenant', () => {
    const tenantGrounds = getTerminationGroundsForRole('tenant')
    const codes = tenantGrounds.map(g => g.code)

    expect(codes).toContain('MUTUAL')
    expect(codes).toContain('LNO_172_3_A')
    expect(codes).toContain('LNO_172_3_B')
    expect(codes).toContain('LNO_172_3_C')
    expect(codes).toContain('NO_STATED_GROUND')
    expect(codes).not.toContain('LNO_172_2_B')
    expect(codes).not.toContain('LNO_172_2_C')
  })

  it('filters by mode', () => {
    const agreementGrounds = getTerminationGroundsForRole('tenant', 'agreement')
    expect(agreementGrounds.map(g => g.code)).toEqual(['MUTUAL'])

    const unilateralTenant = getTerminationGroundsForRole(
      'tenant',
      'unilateral'
    )
    expect(unilateralTenant.map(g => g.code)).toEqual([
      'LNO_172_3_A',
      'LNO_172_3_B',
      'LNO_172_3_C',
      'NO_STATED_GROUND',
    ])
  })

  it('validates isGroundAllowedForRole correctly', () => {
    expect(isGroundAllowedForRole('MUTUAL', 'tenant', 'agreement')).toBe(true)
    expect(isGroundAllowedForRole('MUTUAL', 'landlord', 'agreement')).toBe(true)
    expect(isGroundAllowedForRole('MUTUAL', 'tenant', 'unilateral')).toBe(false)

    expect(
      isGroundAllowedForRole('LNO_172_2_B', 'landlord', 'unilateral')
    ).toBe(true)
    expect(isGroundAllowedForRole('LNO_172_2_B', 'tenant', 'unilateral')).toBe(
      false
    )

    expect(isGroundAllowedForRole('LNO_172_3_A', 'tenant', 'unilateral')).toBe(
      true
    )
    expect(
      isGroundAllowedForRole('LNO_172_3_A', 'landlord', 'unilateral')
    ).toBe(false)

    expect(
      isGroundAllowedForRole('NO_STATED_GROUND', 'tenant', 'unilateral')
    ).toBe(true)
    expect(
      isGroundAllowedForRole('NO_STATED_GROUND', 'landlord', 'unilateral')
    ).toBe(false)
    expect(
      isGroundAllowedForRole('NO_STATED_GROUND', 'tenant', 'agreement')
    ).toBe(false)

    expect(isGroundAllowedForRole('INVALID_CODE', 'tenant', 'unilateral')).toBe(
      false
    )
  })

  it('retrieves detailed ground info', () => {
    const ground = getTerminationGround('LNO_172_2_B')
    expect(ground).toBeDefined()
    expect(ground?.citation).toContain('Điều 172')
    expect(ground?.description).toContain('03 tháng')
  })
})
