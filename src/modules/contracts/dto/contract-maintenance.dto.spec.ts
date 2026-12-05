import { plainToInstance } from 'class-transformer'
import { validateSync } from 'class-validator'
import { CreateMaintenanceRequestDto } from './contract-maintenance.dto'

const errorsOf = (input: Record<string, unknown>): string[] =>
  validateSync(plainToInstance(CreateMaintenanceRequestDto, input)).map(
    error => error.property
  )

describe('CreateMaintenanceRequestDto', () => {
  it('nhận mô tả hợp lệ kèm tối đa 5 ảnh', () => {
    expect(
      errorsOf({
        description: 'Điều hòa phòng ngủ không lạnh',
        images: Array.from({ length: 5 }, (_, i) => `https://cdn/x/${i}.jpg`),
      })
    ).toEqual([])
  })

  it('từ chối mô tả ngắn hơn 10 ký tự sau khi trim', () => {
    expect(errorsOf({ description: '   hỏng   ' })).toEqual(['description'])
  })

  it('từ chối hơn 5 ảnh', () => {
    expect(
      errorsOf({
        description: 'Điều hòa phòng ngủ không lạnh',
        images: Array.from({ length: 6 }, (_, i) => `https://cdn/x/${i}.jpg`),
      })
    ).toEqual(['images'])
  })
})
