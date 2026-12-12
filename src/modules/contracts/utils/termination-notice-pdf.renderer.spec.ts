import { renderTerminationNoticePdf } from './termination-notice-pdf.renderer'

const countPages = (pdf: Buffer): number =>
  (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length

describe('renderTerminationNoticePdf', () => {
  const mockContract = {
    contractCode: 'HD-2026-TEST',
    propertyTitle: 'Căn hộ River Park',
    propertyAddress: '123 Nguyễn Hữu Thọ, Q7, TP.HCM',
    landlordName: 'Nguyễn Văn A',
    tenantName: 'Trần Thị B',
  }

  it('renders a valid PDF for agreement mode', async () => {
    const mockRequest = {
      mode: 'agreement' as const,
      initiatorRole: 'tenant' as const,
      groundCode: 'MUTUAL' as const,
      reason:
        'Hai bên thống nhất kết thúc hợp đồng trước hạn do nhu cầu chuyển nơi ở.',
      effectiveDate: new Date('2026-12-01T00:00:00Z'),
      deliveredAt: new Date('2026-11-01T08:00:00Z'),
      noticeDaysApplied: null,
      status: 'accepted' as const,
      response: {
        kind: 'accepted' as const,
        note: 'Đồng ý với ngày hiệu lực đề xuất',
        at: new Date('2026-11-02T10:00:00Z'),
        signatureHash: 'abc123hash',
      },
      idempotencyKey: 'idemp-1',
      createdAt: new Date('2026-11-01T08:00:00Z'),
    }

    const buffer = await renderTerminationNoticePdf(mockContract, mockRequest)
    expect(buffer).toBeInstanceOf(Buffer)
    expect(buffer.subarray(0, 5).toString('ascii')).toBe('%PDF-')
    expect(buffer.length).toBeGreaterThan(1000)
  })

  it('renders a valid PDF for unilateral notice mode', async () => {
    const mockRequest = {
      mode: 'unilateral' as const,
      initiatorRole: 'tenant' as const,
      groundCode: 'LNO_172_3_A' as const,
      reason: 'Bên cho thuê không khắc phục sự cố thấm dột nghiêm trọng.',
      effectiveDate: new Date('2026-12-15T00:00:00Z'),
      deliveredAt: new Date('2026-11-15T08:00:00Z'),
      noticeDaysApplied: 30,
      status: 'delivered' as const,
      response: null,
      idempotencyKey: 'idemp-2',
      createdAt: new Date('2026-11-15T08:00:00Z'),
    }

    const buffer = await renderTerminationNoticePdf(mockContract, mockRequest)
    expect(buffer).toBeInstanceOf(Buffer)
    expect(buffer.subarray(0, 5).toString('ascii')).toBe('%PDF-')
    expect(buffer.length).toBeGreaterThan(1000)
    // Nội dung ngắn phải gọn trong 1 trang, không bị ngắt trang giữa các dòng.
    expect(countPages(buffer)).toBe(1)
  })

  it('renders a valid PDF with objection response', async () => {
    const mockRequest = {
      mode: 'unilateral' as const,
      initiatorRole: 'tenant' as const,
      groundCode: 'NO_STATED_GROUND' as const,
      reason: 'Chuyển công tác về quê',
      effectiveDate: new Date('2026-12-20T00:00:00Z'),
      deliveredAt: new Date('2026-11-20T08:00:00Z'),
      noticeDaysApplied: 30,
      status: 'delivered' as const,
      response: {
        kind: 'objection' as const,
        note: 'Yêu cầu bồi thường tiền cọc theo hợp đồng',
        at: new Date('2026-11-21T09:00:00Z'),
      },
      idempotencyKey: 'idemp-3',
      createdAt: new Date('2026-11-20T08:00:00Z'),
    }

    const buffer = await renderTerminationNoticePdf(mockContract, mockRequest)
    expect(buffer).toBeInstanceOf(Buffer)
    expect(buffer.subarray(0, 5).toString('ascii')).toBe('%PDF-')
  })
})
