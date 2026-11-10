import { ValidationPipe } from '@nestjs/common'
import { CreateTerminationRequestDto } from './contract-termination.dto'

const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
})
const base = {
  mode: 'unilateral',
  groundCode: 'LNO_172_3_A',
  reason: 'Hu hong nang',
  effectiveDate: '2030-01-01T00:00:00.000Z',
  idempotencyKey: 'k1',
}
const run = (body: Record<string, unknown>): Promise<unknown> =>
  pipe.transform(body, { type: 'body', metatype: CreateTerminationRequestDto })

describe('CreateTerminationRequestDto confirmSignature', () => {
  it.each([[undefined], [true], [false]])('accepts %s', async value => {
    const body: Record<string, unknown> = { ...base }
    if (value !== undefined) body.confirmSignature = value
    await expect(run(body)).resolves.toBeDefined()
  })

  it.each([['yes'], [1]])('rejects non-boolean %j', async value => {
    await expect(run({ ...base, confirmSignature: value })).rejects.toThrow()
  })
})
