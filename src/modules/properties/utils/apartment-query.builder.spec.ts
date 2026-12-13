import { buildApartmentQuery } from './apartment-query.builder'

describe('buildApartmentQuery OR and AND grouping', () => {
  it('combines search into query.$or when search is provided alone', () => {
    const query = buildApartmentQuery({ search: 'Vinhomes' })

    expect(query.$or).toBeDefined()
    expect(query.$or).toHaveLength(5)
    expect(query.$or).toMatchObject([
      { title: { $options: 'i' } },
      { description: { $options: 'i' } },
      { location: { $options: 'i' } },
      { projectName: { $options: 'i' } },
      { district: { $options: 'i' } },
    ])
    for (const clause of query.$or ?? []) {
      const field = Object.keys(clause)[0]
      if (field) {
        const val = clause[field] as { $regex?: unknown }
        expect(typeof val?.$regex).toBe('string')
      }
    }
    expect(query.$and).toBeUndefined()
  })

  it('combines hasMedia into query.$or when hasMedia is true alone', () => {
    const query = buildApartmentQuery({ hasMedia: true })

    expect(query.$or).toBeDefined()
    expect(query.$or).toEqual([
      { 'gallery.0': { $exists: true } },
      { 'images360.0': { $exists: true } },
      { vrUrl: { $ne: '' } },
    ])
    expect(query.$and).toBeUndefined()
  })

  it('combines search and hasMedia into query.$and of {$or} groups when both are present', () => {
    const query = buildApartmentQuery({ search: 'Vinhomes', hasMedia: true })

    expect(query.$or).toBeUndefined()
    expect(query.$and).toBeDefined()
    expect(query.$and).toHaveLength(2)

    const [firstGroup, secondGroup] = query.$and!
    expect(firstGroup).toMatchObject({
      $or: [
        { title: { $options: 'i' } },
        { description: { $options: 'i' } },
        { location: { $options: 'i' } },
        { projectName: { $options: 'i' } },
        { district: { $options: 'i' } },
      ],
    })
    for (const clause of firstGroup?.$or ?? []) {
      const field = Object.keys(clause)[0]
      if (field) {
        const val = clause[field] as { $regex?: unknown }
        expect(typeof val?.$regex).toBe('string')
      }
    }
    expect(secondGroup).toEqual({
      $or: [
        { 'gallery.0': { $exists: true } },
        { 'images360.0': { $exists: true } },
        { vrUrl: { $ne: '' } },
      ],
    })
  })

  it('does not create $or or $and when neither search nor hasMedia is provided', () => {
    const query = buildApartmentQuery({ city: 'Hà Nội' })

    expect(query.$or).toBeUndefined()
    expect(query.$and).toBeUndefined()
    expect(query.city).toEqual({ $regex: 'Hà Nội|HN', $options: 'i' })
  })

  it('ignores empty or whitespace search and hasMedia=false', () => {
    const query = buildApartmentQuery({ search: '   ', hasMedia: false })

    expect(query.$or).toBeUndefined()
    expect(query.$and).toBeUndefined()
  })

  it('preserves other filter conditions when search and hasMedia are combined', () => {
    const query = buildApartmentQuery({
      search: 'Vinhomes',
      hasMedia: true,
      category: 'Chung cư cao cấp',
      minPrice: 10,
    })

    expect(query.$and).toHaveLength(2)
    expect(query.category).toBe('Chung cư cao cấp')
    expect(query.priceMonthly).toEqual({ $gte: 10_000_000 })
  })

  it('returns default status filter when filters is empty or undefined', () => {
    const queryEmpty = buildApartmentQuery({})
    expect(queryEmpty.status).toEqual({ $in: ['available', 'rented'] })

    const queryUndefined = buildApartmentQuery(undefined)
    expect(queryUndefined.status).toEqual({ $in: ['available', 'rented'] })
  })

  it('onlyAvailable keeps only vacant apartments without reservation, application or deposit', () => {
    const query = buildApartmentQuery({ onlyAvailable: true })

    expect(query.status).toBe('available')
    expect(query['rentalReservation.contractId']).toEqual({ $in: [null, ''] })
    expect(query['rentalReservation.applicationId']).toEqual({
      $in: [null, ''],
    })
    expect(query['rentalReservation.mode']).toEqual({ $ne: 'deposit-paid' })
  })

  it('does not restrict availability when onlyAvailable is false or missing', () => {
    const query = buildApartmentQuery({ onlyAvailable: false })

    expect(query.status).toEqual({ $in: ['available', 'rented'] })
    expect(query['rentalReservation.contractId']).toBeUndefined()
  })

  it('escapes regex special characters in search so parentheses are matched literally', () => {
    const query = buildApartmentQuery({ search: 'căn hộ (2PN' })
    const titleClause = query.$or?.[0] as {
      title?: { $regex?: string; $options?: string }
    }
    const pattern = titleClause?.title?.$regex
    expect(typeof pattern).toBe('string')

    const regex = new RegExp(pattern!, titleClause?.title?.$options)
    expect(regex.test('Căn hộ (2PN) đẹp')).toBe(true)
    expect(regex.test('Căn hộ 2PN đẹp')).toBe(false)
  })

  it('escapes wildcard characters in search so ".*" does not match arbitrary strings', () => {
    const query = buildApartmentQuery({ search: '.*' })
    const titleClause = query.$or?.[0] as {
      title?: { $regex?: string; $options?: string }
    }
    const regex = new RegExp(
      titleClause.title!.$regex!,
      titleClause.title!.$options
    )

    expect(regex.test('Vinhomes Grand Park')).toBe(false)
    expect(regex.test('ab.*cd')).toBe(true)
  })

  it('escapes regex special characters in city, district, ward, street, projectName, and furniture filters', () => {
    const query = buildApartmentQuery({
      city: 'Đà Nẵng (Cũ)',
      district: 'Quận 1+2',
      ward: 'Phường [A]',
      street: 'Đường 3.2',
      projectName: 'Sunwah (Pearl)',
      furniture: 'Full *2026*',
    })

    const assertLiteralMatch = (
      clause: unknown,
      matching: string,
      nonMatching: string
    ): void => {
      const { $regex, $options } = clause as {
        $regex: string
        $options: string
      }
      const re = new RegExp($regex, $options)
      expect(re.test(matching)).toBe(true)
      expect(re.test(nonMatching)).toBe(false)
    }

    assertLiteralMatch(query.city, 'Đà Nẵng (Cũ)', 'Đà Nẵng Cũ')
    assertLiteralMatch(query.district, 'Quận 1+2', 'Quận 112')
    assertLiteralMatch(query.ward, 'Phường [A]', 'Phường A')
    assertLiteralMatch(query.street, 'Đường 3.2', 'Đường 3a2')
    assertLiteralMatch(query.projectName, 'Sunwah (Pearl)', 'Sunwah Pearl')
    assertLiteralMatch(query.furniture, 'Full *2026*', 'Full 2026')
  })
})
