import { toSmartCaCertificateListDto } from './smartca-signing.dto'

describe('toSmartCaCertificateListDto', () => {
  it('keeps the certificate kind so clients can pick the integrated one', () => {
    const dto = toSmartCaCertificateListDto([
      { serialNumber: 'A', isValid: true, serviceType: 'SMARTCA' },
      { serialNumber: 'B', isValid: true, serviceType: 'ESEAL' },
      { serialNumber: 'C', isValid: true },
    ] as never)

    expect(dto.certificates.map(item => item.serviceType)).toEqual([
      'SMARTCA',
      'ESEAL',
      undefined,
    ])
    expect('serviceType' in (dto.certificates[2] ?? {})).toBe(false)
  })
})
