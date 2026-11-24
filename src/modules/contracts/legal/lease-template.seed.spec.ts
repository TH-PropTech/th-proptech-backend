import { buildReviewedLeaseTemplateSeed } from './lease-template.seed'
import { DEPOSIT_REFUND_DUE_TEXT } from '../../rental/utils/deposit-refund.constants'

describe('reviewed lease template seed', () => {
  it.each([
    'PRIVATE_CIVIL_APARTMENT_LEASE',
    'REAL_ESTATE_BUSINESS_STANDARD',
  ] as const)('contains a complete reviewed %s baseline', profile => {
    const seed = buildReviewedLeaseTemplateSeed(profile)

    expect(seed.schemaVersion).toBe(2)
    expect(seed.clauses).toHaveLength(12)
    expect(seed.annexDefinitions).toHaveLength(4)
    expect(seed.allowedVariables).toEqual(
      expect.arrayContaining([
        'monthlyRent',
        'latePenaltyRate',
        'moveOutResponseDays',
      ])
    )
    expect(seed.clauses.every(clause => clause.protected)).toBe(true)
    expect(seed.clauses.every(clause => clause.contentHash.length === 64)).toBe(
      true
    )
    expect(seed.reviewReference).toContain('PROP-399')
    expect(seed.reviewReference).toContain('ECONFIRM-AFTER-SIGNING')
  })

  it('contains Housing Law 172 grounds (>= 03 months rent debt) and platform notification clause in Điều 11', () => {
    const seed = buildReviewedLeaseTemplateSeed('PRIVATE_CIVIL_APARTMENT_LEASE')
    const article11 = seed.clauses[10]!

    expect(article11.heading).toBe('Chấm dứt hợp đồng và sự kiện bất khả kháng')
    expect(article11.content).toContain('từ 03 tháng trở lên')
    expect(article11.content).toContain('khoản 2 Điều 172 Luật Nhà ở 2023')
    expect(article11.content).toContain('khoản 3 Điều 172 Luật Nhà ở 2023')
    expect(article11.content).toContain(
      'nền tảng TH-PropTech có giá trị pháp lý tương đương'
    )
  })

  it('declares the move-out variable as allowed and referenced by Điều 9', () => {
    const seed = buildReviewedLeaseTemplateSeed('PRIVATE_CIVIL_APARTMENT_LEASE')
    const article9 = seed.clauses[8]!

    expect(seed.allowedVariables).toContain('moveOutResponseDays')
    expect(article9.variableRefs).toContain('moveOutResponseDays')
    expect(article9.content).toContain('{{moveOutResponseDays}}')
  })

  it('requires refunding the undisputed deposit part and states the platform is only a technical intermediary', () => {
    const seed = buildReviewedLeaseTemplateSeed('PRIVATE_CIVIL_APARTMENT_LEASE')
    const article9 = seed.clauses[8]!
    const article12 = seed.clauses[11]!

    expect(article9.content).toContain(
      'Bên A vẫn phải hoàn trả cho Bên B phần tiền đặt cọc không có tranh chấp'
    )
    expect(article9.content).toContain(
      'Phần tiền đang tranh chấp do hai Bên tự thỏa thuận'
    )
    expect(article12.content).toContain('dịch vụ trung gian kỹ thuật')
    expect(article12.content).toContain(
      'không hòa giải, không phân xử, không xét xử'
    )
  })

  it('uses the shared 07 calendar-day refund wording and drops working days for the deposit', () => {
    const article5 = buildReviewedLeaseTemplateSeed(
      'PRIVATE_CIVIL_APARTMENT_LEASE'
    ).clauses[4]!
    expect(article5.content).toContain(DEPOSIT_REFUND_DUE_TEXT)
    expect(article5.content).not.toContain('ngày làm việc')
  })
})
