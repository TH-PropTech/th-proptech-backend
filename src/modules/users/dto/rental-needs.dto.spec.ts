import { ValidationPipe, BadRequestException } from '@nestjs/common'
import { UpdateRentalNeedsDto } from './rental-needs.dto'

describe('UpdateRentalNeedsDto [uc_search_apartment]', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
  })
  const valid = {
    monthlyBudget: 6000000,
    city: 'Thành phố Hồ Chí Minh',
    ward: '',
    bedrooms: 2,
    needsGym: false,
    needsParking: true,
  }
  const run = (value: unknown): Promise<unknown> =>
    pipe.transform(value, { type: 'body', metatype: UpdateRentalNeedsDto })

  it('accepts a valid body', async () => {
    await expect(run(valid)).resolves.toMatchObject(valid)
  })

  it.each([
    ['budget below minimum', { ...valid, monthlyBudget: 100000 }],
    ['non-integer budget', { ...valid, monthlyBudget: 1000000.5 }],
    ['empty city', { ...valid, city: '' }],
    ['ward too long', { ...valid, ward: 'x'.repeat(101) }],
    ['bedrooms above 5', { ...valid, bedrooms: 6 }],
    ['non-boolean gym', { ...valid, needsGym: 'yes' }],
    ['unknown field', { ...valid, age: 25 }],
  ])('rejects %s', async (_label, body) => {
    await expect(run(body)).rejects.toBeInstanceOf(BadRequestException)
  })
})
