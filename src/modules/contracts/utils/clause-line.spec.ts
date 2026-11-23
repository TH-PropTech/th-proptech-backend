import { parseClauseLine } from './clause-line'

describe('parseClauseLine', () => {
  it('marks a line wrapped in ** as emphasis and strips the markers', () => {
    expect(parseClauseLine('  **5. XÁC NHẬN ĐIỆN TỬ**  ')).toEqual({
      text: '5. XÁC NHẬN ĐIỆN TỬ',
      emphasis: true,
    })
  })

  it('keeps ordinary lines and stray asterisks untouched', () => {
    expect(parseClauseLine('1. Giá thuê **không** đổi.')).toEqual({
      text: '1. Giá thuê **không** đổi.',
      emphasis: false,
    })
    expect(parseClauseLine('****')).toEqual({ text: '****', emphasis: false })
  })
})
