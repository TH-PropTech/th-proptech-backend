import { ObjectId } from 'mongodb'
import type { Contract } from '../modules/contracts/schemas/contract.schema'
import type { ContractTerminationRequest } from '../modules/contracts/schemas/contract-termination-request.schema'

export interface DemoScenarioContractData {
  scenarioNumber: number
  scenarioName: string
  contract: Partial<Contract>
  terminationRequest?: Partial<ContractTerminationRequest> | undefined
}

/**
 * Dữ liệu seed demo cho 6 kịch bản chấm dứt hợp đồng (OpenSpec contract-party-termination):
 * 1. Hai bên thỏa thuận chấm dứt sớm (LNO 171.2.b).
 * 2. Khách thuê đơn phương có căn cứ (LNO 172.3.a - chủ nhà không sửa chữa hư hỏng nặng).
 * 3. Khách thuê đơn phương không nêu căn cứ (NO_STATED_GROUND - chuyển công tác).
 * 4. Chủ nhà đơn phương vì nợ tiền thuê từ 03 tháng trở lên (LNO 172.2.b).
 * 5. Bên nhận phản đối -> xuất gói bằng chứng tranh chấp.
 * 6. Chấm dứt khách quan do thu hồi nhà ở (LNO 171.2.c) - Staff thực hiện.
 */
export const CONTRACT_TERMINATION_DEMO_SCENARIOS: DemoScenarioContractData[] = [
  {
    scenarioNumber: 1,
    scenarioName: 'Hai bên thỏa thuận chấm dứt sớm (LNO 171.2.b)',
    contract: {
      _id: new ObjectId('673000000000000000000001'),
      contractCode: 'HD-DEMO-01-THOATHUAN',
      status: 'active',
      tenantId: 'demo-tenant-01',
      landlordId: 'demo-landlord-01',
      propertyId: '672000000000000000000001',
      propertyTitle: 'Căn hộ Sunrise City W1-1204',
      propertyAddress: '23 Nguyễn Hữu Thọ, Phường Tân Hưng, Quận 7, TP.HCM',
      tenantName: 'Lê Văn An',
      landlordName: 'Nguyễn Thị Bình',
      monthlyRent: 15_000_000,
      deposit: 30_000_000,
      paymentDay: 5,
      terminationNoticeDays: 30,
      startDate: new Date('2026-01-01T00:00:00.000Z'),
      endDate: new Date('2027-01-01T00:00:00.000Z'),
      terminationRequestId: '674000000000000000000001',
      terminationEffectiveAt: new Date('2026-11-20T00:00:00.000Z'),
    },
    terminationRequest: {
      _id: new ObjectId('674000000000000000000001'),
      contractId: '673000000000000000000001',
      mode: 'agreement',
      initiatorRole: 'tenant',
      initiatorId: 'demo-tenant-01',
      counterpartyId: 'demo-landlord-01',
      groundCode: 'MUTUAL',
      reason:
        'Hai bên thống nhất kết thúc hợp đồng sớm do khách thuê có kế hoạch định cư.',
      attachments: [],
      effectiveDate: new Date('2026-11-20T00:00:00.000Z'),
      noticeDaysApplied: null,
      status: 'accepted',
      deliveredAt: new Date('2026-11-05T08:00:00.000Z'),
      response: {
        kind: 'accepted',
        note: 'Đồng ý thỏa thuận chấm dứt theo đề xuất.',
        at: new Date('2026-11-06T10:00:00.000Z'),
        signatureHash: 'hash-demo-signature-01',
      },
      idempotencyKey: 'demo-key-scenario-1',
      documentHash: 'hash-pdf-doc-01',
    },
  },
  {
    scenarioNumber: 2,
    scenarioName:
      'Khách thuê đơn phương có căn cứ (LNO 172.3.a - hư hỏng nặng)',
    contract: {
      _id: new ObjectId('673000000000000000000002'),
      contractCode: 'HD-DEMO-02-DONPHUONG-CO-CANCU',
      status: 'active',
      tenantId: 'demo-tenant-02',
      landlordId: 'demo-landlord-02',
      propertyId: '672000000000000000000002',
      propertyTitle: 'Căn hộ The Sun Avenue SAV2-0803',
      propertyAddress: '28 Mai Chí Thọ, Phường An Phú, TP. Thủ Đức, TP.HCM',
      tenantName: 'Hoàng Minh Tuấn',
      landlordName: 'Võ Thị Cúc',
      monthlyRent: 12_000_000,
      deposit: 24_000_000,
      paymentDay: 1,
      terminationNoticeDays: 30,
      startDate: new Date('2026-03-01T00:00:00.000Z'),
      endDate: new Date('2027-03-01T00:00:00.000Z'),
      terminationRequestId: '674000000000000000000002',
      terminationEffectiveAt: new Date('2026-12-15T00:00:00.000Z'),
    },
    terminationRequest: {
      _id: new ObjectId('674000000000000000000002'),
      contractId: '673000000000000000000002',
      mode: 'unilateral',
      initiatorRole: 'tenant',
      initiatorId: 'demo-tenant-02',
      counterpartyId: 'demo-landlord-02',
      groundCode: 'LNO_172_3_A',
      reason:
        'Đường ống nước âm tường bị rò rỉ ngấm sàn nghiêm trọng, đã thông báo nhiều lần nhưng chủ nhà không sửa chữa.',
      attachments: ['https://cdn.example.com/demo/ro-ri-nuoc.jpg'],
      effectiveDate: new Date('2026-12-15T00:00:00.000Z'),
      noticeDaysApplied: 30,
      status: 'delivered',
      deliveredAt: new Date('2026-11-08T09:00:00.000Z'),
      response: {
        kind: 'acknowledged',
        note: 'Đã nhận thông báo của khách thuê.',
        at: new Date('2026-11-08T11:00:00.000Z'),
      },
      idempotencyKey: 'demo-key-scenario-2',
      documentHash: 'hash-pdf-doc-02',
    },
  },
  {
    scenarioNumber: 3,
    scenarioName:
      'Khách thuê đơn phương không nêu căn cứ (NO_STATED_GROUND - mất cọc BLDS 328)',
    contract: {
      _id: new ObjectId('673000000000000000000003'),
      contractCode: 'HD-DEMO-03-DONPHUONG-KHONG-CANCU',
      status: 'active',
      tenantId: 'demo-tenant-03',
      landlordId: 'demo-landlord-03',
      propertyId: '672000000000000000000003',
      propertyTitle: 'Căn hộ Masteri Thảo Điền T4-1502',
      propertyAddress:
        '159 Xa Lộ Hà Nội, Phường Thảo Điền, TP. Thủ Đức, TP.HCM',
      tenantName: 'Đặng Quốc Huy',
      landlordName: 'Trịnh Hoài Nam',
      monthlyRent: 18_000_000,
      deposit: 36_000_000,
      paymentDay: 10,
      terminationNoticeDays: 30,
      startDate: new Date('2026-02-01T00:00:00.000Z'),
      endDate: new Date('2027-02-01T00:00:00.000Z'),
      terminationRequestId: '674000000000000000000003',
      terminationEffectiveAt: new Date('2026-12-10T00:00:00.000Z'),
    },
    terminationRequest: {
      _id: new ObjectId('674000000000000000000003'),
      contractId: '673000000000000000000003',
      mode: 'unilateral',
      initiatorRole: 'tenant',
      initiatorId: 'demo-tenant-03',
      counterpartyId: 'demo-landlord-03',
      groundCode: 'NO_STATED_GROUND',
      reason:
        'Chuyển công tác ra Hà Nội đột xuất, tự nguyện chấp nhận xử lý tiền đặt cọc theo quy định pháp luật.',
      attachments: [],
      effectiveDate: new Date('2026-12-10T00:00:00.000Z'),
      noticeDaysApplied: 30,
      status: 'delivered',
      deliveredAt: new Date('2026-11-08T09:30:00.000Z'),
      response: null,
      idempotencyKey: 'demo-key-scenario-3',
      documentHash: 'hash-pdf-doc-03',
    },
  },
  {
    scenarioNumber: 4,
    scenarioName:
      'Chủ nhà đơn phương vì nợ tiền thuê từ 03 tháng trở lên (LNO 172.2.b)',
    contract: {
      _id: new ObjectId('673000000000000000000004'),
      contractCode: 'HD-DEMO-04-CHUNHA-NO-TIEN-THUE',
      status: 'active',
      tenantId: 'demo-tenant-04',
      landlordId: 'demo-landlord-04',
      propertyId: '672000000000000000000004',
      propertyTitle: 'Căn hộ Lexington Residence LC-1805',
      propertyAddress: '67 Mai Chí Thọ, Phường An Phú, TP. Thủ Đức, TP.HCM',
      tenantName: 'Phạm Đức Long',
      landlordName: 'Đỗ Thị Lan',
      monthlyRent: 14_000_000,
      deposit: 28_000_000,
      paymentDay: 1,
      terminationNoticeDays: 30,
      startDate: new Date('2026-01-01T00:00:00.000Z'),
      endDate: new Date('2027-01-01T00:00:00.000Z'),
      terminationRequestId: '674000000000000000000004',
      terminationEffectiveAt: new Date('2026-12-10T00:00:00.000Z'),
    },
    terminationRequest: {
      _id: new ObjectId('674000000000000000000004'),
      contractId: '673000000000000000000004',
      mode: 'unilateral',
      initiatorRole: 'landlord',
      initiatorId: 'demo-landlord-04',
      counterpartyId: 'demo-tenant-04',
      groundCode: 'LNO_172_2_B',
      reason:
        'Khách thuê chưa thanh toán tiền thuê các tháng 8, 9, 10 năm 2026, quá hạn từ 03 tháng trở lên không có lý do chính đáng.',
      attachments: [],
      effectiveDate: new Date('2026-12-10T00:00:00.000Z'),
      noticeDaysApplied: 30,
      status: 'delivered',
      deliveredAt: new Date('2026-11-08T10:00:00.000Z'),
      response: null,
      idempotencyKey: 'demo-key-scenario-4',
      documentHash: 'hash-pdf-doc-04',
    },
  },
  {
    scenarioNumber: 5,
    scenarioName: 'Bên nhận phản đối -> xuất gói bằng chứng tranh chấp',
    contract: {
      _id: new ObjectId('673000000000000000000005'),
      contractCode: 'HD-DEMO-05-PHAN-DOI-TRANH-CHAP',
      status: 'active',
      tenantId: 'demo-tenant-05',
      landlordId: 'demo-landlord-05',
      propertyId: '672000000000000000000005',
      propertyTitle: 'Căn hộ Vinhomes Central Park L6-2201',
      propertyAddress:
        '208 Nguyễn Hữu Cảnh, Phường 22, Quận Bình Thạnh, TP.HCM',
      tenantName: 'Ngô Thanh Hải',
      landlordName: 'Vũ Đức Thịnh',
      monthlyRent: 22_000_000,
      deposit: 44_000_000,
      paymentDay: 15,
      terminationNoticeDays: 30,
      startDate: new Date('2026-04-01T00:00:00.000Z'),
      endDate: new Date('2027-04-01T00:00:00.000Z'),
      terminationRequestId: '674000000000000000000005',
      terminationEffectiveAt: new Date('2026-12-15T00:00:00.000Z'),
    },
    terminationRequest: {
      _id: new ObjectId('674000000000000000000005'),
      contractId: '673000000000000000000005',
      mode: 'unilateral',
      initiatorRole: 'tenant',
      initiatorId: 'demo-tenant-05',
      counterpartyId: 'demo-landlord-05',
      groundCode: 'LNO_172_3_A',
      reason: 'Hệ thống điều hòa trung tâm bị hỏng không được khắc phục.',
      attachments: [],
      effectiveDate: new Date('2026-12-15T00:00:00.000Z'),
      noticeDaysApplied: 30,
      status: 'delivered',
      deliveredAt: new Date('2026-11-08T10:15:00.000Z'),
      response: {
        kind: 'objection',
        note: 'Chủ nhà đã cử kỹ thuật viên tới ngày 02/11 nhưng khách thuê không có mặt mở cửa và không hẹn lại.',
        at: new Date('2026-11-08T14:30:00.000Z'),
      },
      idempotencyKey: 'demo-key-scenario-5',
      documentHash: 'hash-pdf-doc-05',
    },
  },
  {
    scenarioNumber: 6,
    scenarioName:
      'Chấm dứt khách quan do thu hồi nhà ở (LNO 171.2.c) - Staff thực hiện',
    contract: {
      _id: new ObjectId('673000000000000000000006'),
      contractCode: 'HD-DEMO-06-STAFF-KHACH-QUAN',
      status: 'terminated',
      tenantId: 'demo-tenant-06',
      landlordId: 'demo-landlord-06',
      propertyId: '672000000000000000000006',
      propertyTitle: 'Căn hộ chung cư Cửu Long CL-0402',
      propertyAddress:
        '351/31 Nơ Trang Long, Phường 13, Quận Bình Thạnh, TP.HCM',
      tenantName: 'Bùi Anh Tuấn',
      landlordName: 'Lý Quốc Bảo',
      monthlyRent: 9_000_000,
      deposit: 18_000_000,
      paymentDay: 1,
      terminationNoticeDays: 30,
      startDate: new Date('2026-01-01T00:00:00.000Z'),
      endDate: new Date('2027-01-01T00:00:00.000Z'),
      terminatedAt: new Date('2026-11-08T08:00:00.000Z'),
      terminationReason:
        'Nhà nước thu hồi nhà ở phục vụ dự án công cộng theo điểm c khoản 2 Điều 171 Luật Nhà ở 2023.',
      terminationReasonCode: 'LNO_171_2_C',
      terminationTxHash: '0xmocktxhashstaffscenario06',
    },
    terminationRequest: undefined,
  },
]

export async function seedContractTerminationDemoScenarios(repositories: {
  contractRepo: {
    findOne: (filter: {
      where: { _id?: ObjectId | undefined }
    }) => Promise<unknown>
    save: (entity: Partial<Contract>) => Promise<unknown>
  }
  requestRepo: {
    findOne: (filter: {
      where: { _id?: ObjectId | undefined }
    }) => Promise<unknown>
    save: (entity: Partial<ContractTerminationRequest>) => Promise<unknown>
  }
}): Promise<number> {
  let seeded = 0
  for (const item of CONTRACT_TERMINATION_DEMO_SCENARIOS) {
    const existing = await repositories.contractRepo.findOne({
      where: { _id: item.contract._id },
    })
    if (!existing) {
      await repositories.contractRepo.save(item.contract)
      if (item.terminationRequest) {
        await repositories.requestRepo.save(item.terminationRequest)
      }
      seeded++
    }
  }
  return seeded
}
