import { buildApartmentQuery } from './apartment-query.builder'

describe('buildApartmentQuery OR and AND grouping', () => {
  it('combines search into query.$or when search is provided alone', () => {
    const query = buildApartmentQuery({ search: 'Vinhomes' })

    expect(query.$or).toBeDefined()
    expect(query.$or).toHaveLength(3)
    expect(query.$or).toMatchObject([
      { title: { $options: 'i' } },
      { description: { $options: 'i' } },
      { location: { $options: 'i' } },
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
})
