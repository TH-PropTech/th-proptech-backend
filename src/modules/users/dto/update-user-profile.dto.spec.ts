import { BadRequestException } from '@nestjs/common'
import {
  UpdateUserProfileDto,
  createProfileValidationPipe,
} from './update-user-profile.dto'

const pipe = createProfileValidationPipe()
const meta = { type: 'body' as const, metatype: UpdateUserProfileDto }

const run = (body: unknown): Promise<UpdateUserProfileDto> =>
  pipe.transform(body, meta) as Promise<UpdateUserProfileDto>

const errorsOf = async (
  body: unknown
): Promise<{ field: string; message: string }[]> => {
  try {
    await run(body)
  } catch (e) {
    expect(e).toBeInstanceOf(BadRequestException)
    return (
      (e as BadRequestException).getResponse() as {
        errors: { field: string; message: string }[]
      }
    ).errors
  }
  throw new Error('expected rejection')
}

describe('UpdateUserProfileDto + profile validation pipe', () => {
  it.each([[''], ['   '], ['a'], ['a'.repeat(101)], [' ' + 'a'.repeat(101)]])(
    'rejects fullName %j with field fullName',
    async fullName => {
      const errors = await errorsOf({ fullName })
      expect(errors.length).toBeGreaterThan(0)
      expect(errors.every(e => e.field === 'fullName')).toBe(true)
    }
  )

  it.each([['ab'], ['a'.repeat(100)]])('accepts boundary fullName', async n => {
    await expect(run({ fullName: n })).resolves.toMatchObject({ fullName: n })
  })

  it('trims fullName and phone', async () => {
    const dto = await run({
      fullName: '  Ngô Nhựt Huy  ',
      phone: ' 0912345678 ',
    })
    expect(dto.fullName).toBe('Ngô Nhựt Huy')
    expect(dto.phone).toBe('0912345678')
  })

  it('reports invalid phone under field phone', async () => {
    const errors = await errorsOf({ phone: '12345' })
    expect(errors).toEqual([
      {
        field: 'phone',
        message: 'Số điện thoại không đúng định dạng Việt Nam',
      },
    ])
  })

  it('rejects non-string fullName', async () => {
    const errors = await errorsOf({ fullName: 123 })
    expect(errors[0]?.field).toBe('fullName')
  })

  it('allows empty body (all fields optional)', async () => {
    await expect(run({})).resolves.toEqual({})
  })

  it.each(['email', 'idCardNumber'])('rejects forbidden field %s', async f => {
    const errors = await errorsOf({ fullName: 'Test', [f]: 'x' })
    expect(errors.map(e => e.field)).toContain(f)
  })
})
