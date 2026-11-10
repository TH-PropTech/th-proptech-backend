/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return , @typescript-eslint/require-await */
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { ObjectId } from 'mongodb'
import { ContractTerminationService } from './contract-termination.service'
import { ContractTerminationJob } from '../../jobs/jobs/contract-termination.job'
import { ContractEvidencePackageService } from './contract-evidence-package.service'
import type { Contract } from '../schemas/contract.schema'
import type { ContractTerminationRequest } from '../schemas/contract-termination-request.schema'
import type { Payment } from '../../payments/schemas/payment.schema'
import type { Apartment } from '../../properties/schemas/apartment.schema'

describe('Contract Termination Integration Flow (6 Demo Scenarios to Apartment Release)', () => {
  // In-memory collections
  let contracts: Map<string, Contract>
  let requests: Map<string, ContractTerminationRequest>
  let payments: Map<string, Payment>
  let apartments: Map<string, Apartment>

  // Repositories
  let contractRepo: any
  let requestRepo: any
  let paymentRepo: any
  let apartmentRepo: any

  // Services
  let contractsService: any
  let terminationService: ContractTerminationService
  let terminationJob: ContractTerminationJob

  const tenantId = 'tenant-demo'
  const landlordId = 'landlord-demo'

  const makeApartment = (id: string): Apartment =>
    ({
      _id: new ObjectId(id),
      apartmentNumber: 'A-101',
      status: 'rented',
    }) as unknown as Apartment

  const makeContract = (
    id: string,
    aptId: string,
    overrides: Partial<Contract> = {}
  ): Contract =>
    ({
      _id: new ObjectId(id),
      contractCode: `HD-${id.slice(-4)}`,
      status: 'active',
      tenantId,
      landlordId,
      propertyId: aptId,
      propertyTitle: 'Căn hộ River Park A-101',
      propertyAddress: '123 Nguyễn Hữu Thọ',
      tenantName: 'Trần Khách',
      landlordName: 'Nguyễn Chủ',
      monthlyRent: 10_000_000,
      deposit: 20_000_000,
      paymentDay: 1,
      terminationNoticeDays: 30,
      startDate: new Date(Date.now() - 60 * 86_400_000),
      endDate: new Date(Date.now() + 300 * 86_400_000),
      terminationRequestId: null,
      terminationEffectiveAt: null,
      ...overrides,
    }) as unknown as Contract

  beforeEach(() => {
    contracts = new Map()
    requests = new Map()
    payments = new Map()
    apartments = new Map()

    contractRepo = {
      findOne: vi.fn().mockImplementation(async ({ where }) => {
        if (where._id) {
          return contracts.get(where._id.toHexString()) ?? null
        }
        return null
      }),
      save: vi.fn().mockImplementation(async (c: Contract) => {
        const hex = c._id.toHexString()
        contracts.set(hex, { ...c })
        return contracts.get(hex)
      }),
      find: vi
        .fn()
        .mockImplementation(async () => Array.from(contracts.values())),
    }

    requestRepo = {
      findOne: vi.fn().mockImplementation(async ({ where }) => {
        if (where._id) {
          return requests.get(where._id.toHexString()) ?? null
        }
        if (where.contractId && where.status?.$in) {
          const list = Array.from(requests.values()).filter(
            r =>
              r.contractId === where.contractId &&
              where.status.$in.includes(r.status)
          )
          return list[0] ?? null
        }
        return null
      }),
      find: vi.fn().mockImplementation(async ({ where } = {}) => {
        let list = Array.from(requests.values())
        if (where?.contractId) {
          list = list.filter(r => r.contractId === where.contractId)
        }
        if (
          where?.status?.['$in'] ||
          (where?.status && Array.isArray(where.status._value))
        ) {
          const statuses = where.status.$in ?? where.status._value
          list = list.filter(r => statuses.includes(r.status))
        }
        return list
      }),
      create: vi.fn().mockImplementation((dto: any) => ({
        _id: new ObjectId(),
        createdAt: new Date(),
        updatedAt: new Date(),
        ...dto,
      })),
      save: vi
        .fn()
        .mockImplementation(async (r: ContractTerminationRequest) => {
          const hex = r._id.toHexString()
          requests.set(hex, { ...r })
          return requests.get(hex)
        }),
    }

    paymentRepo = {
      find: vi.fn().mockImplementation(async ({ where } = {}) => {
        let list = Array.from(payments.values())
        if (where?.contractId) {
          list = list.filter(p => p.contractId === where.contractId)
        }
        if (where?.status) {
          list = list.filter(p => p.status === where.status)
        }
        return list
      }),
      save: vi.fn().mockImplementation(async (items: Payment | Payment[]) => {
        if (Array.isArray(items)) {
          for (const item of items) {
            payments.set(item._id.toHexString(), { ...item })
          }
          return items
        }
        payments.set(items._id.toHexString(), { ...items })
        return items
      }),
    }

    apartmentRepo = {
      findOne: vi.fn().mockImplementation(async ({ where }) => {
        if (where._id) return apartments.get(where._id.toHexString()) ?? null
        return null
      }),
      save: vi.fn().mockImplementation(async (apt: Apartment) => {
        apartments.set(apt._id.toHexString(), { ...apt })
        return apt
      }),
    }

    contractsService = {
      applyTermination: vi
        .fn()
        .mockImplementation(async (c: Contract, input: any) => {
          c.status = 'terminated'
          c.terminatedAt = new Date()
          c.terminationReasonCode = input.reasonCode
          c.terminationReason = input.reason
          c.terminationRequestId = input.terminationRequestId
          c.terminationEffectiveAt = input.effectiveAt
          await contractRepo.save(c)
          return c
        }),
      releaseApartmentForContract: vi
        .fn()
        .mockImplementation(async (c: Contract) => {
          const apt = apartments.get(c.propertyId)
          if (apt) {
            apt.status = 'available'
            await apartmentRepo.save(apt)
          }
        }),
      terminateContract: vi
        .fn()
        .mockImplementation(
          async (c: Contract, actorId: string, input: any) => {
            return contractsService.applyTermination(c, {
              actorId,
              reasonCode: input.reasonCode,
              reason: input.reason,
              idempotencyKey: input.idempotencyKey,
            })
          }
        ),
    }

    terminationService = new ContractTerminationService(
      contractRepo,
      requestRepo,
      contractsService
    )

    terminationJob = new ContractTerminationJob(
      contractRepo,
      requestRepo,
      paymentRepo,
      contractsService
    )
  })

  // --------------------------------------------------------------------------
  // Kịch bản 1: Hai bên thỏa thuận chấm dứt sớm -> Job chạy -> Trả nhà nhả căn
  // --------------------------------------------------------------------------
  it('Kịch bản 1: Hai bên thỏa thuận chấm dứt sớm, job áp dụng hiệu lực, nhả căn sau khi hoàn tất trả nhà', async () => {
    const aptId = new ObjectId().toHexString()
    const apt = makeApartment(aptId)
    apartments.set(aptId, apt)

    const cId = new ObjectId().toHexString()
    const contract = makeContract(cId, aptId)
    contracts.set(cId, contract)

    const now = new Date()
    const effectiveDate = new Date(now.getTime() + 10 * 86_400_000)

    // Tạo các kỳ thanh toán: 1 kỳ đã qua (paid), 2 kỳ tương lai (unpaid)
    const pPast: Payment = {
      _id: new ObjectId(),
      contractId: cId,
      status: 'paid',
      dueDate: new Date(now.getTime() - 10 * 86_400_000),
    } as any
    const pFuture1: Payment = {
      _id: new ObjectId(),
      contractId: cId,
      status: 'unpaid',
      dueDate: new Date(effectiveDate.getTime() + 5 * 86_400_000),
    } as any
    const pFuture2: Payment = {
      _id: new ObjectId(),
      contractId: cId,
      status: 'unpaid',
      dueDate: new Date(effectiveDate.getTime() + 35 * 86_400_000),
    } as any
    payments.set(pPast._id.toHexString(), pPast)
    payments.set(pFuture1._id.toHexString(), pFuture1)
    payments.set(pFuture2._id.toHexString(), pFuture2)

    // 1. Tenant tạo yêu cầu thỏa thuận chấm dứt
    const req = await terminationService.create(
      cId,
      {
        mode: 'agreement',
        groundCode: 'MUTUAL',
        reason: 'Hai bên thỏa thuận chấm dứt sớm do chuyển nơi sinh sống',
        effectiveDate,
        idempotencyKey: 'idem-scenario-1',
        confirmSignature: true,
      },
      tenantId,
      false
    )
    expect(req.status).toBe('pending-counterparty')
    expect(req.mode).toBe('agreement')

    // 2. Landlord đồng ý và ký xác nhận
    const initialDocHash = req.documentHash
    const accepted = await terminationService.accept(
      cId,
      req._id.toHexString(),
      { signatureHash: initialDocHash },
      landlordId
    )
    expect(accepted.status).toBe('accepted')
    expect(accepted.response?.signatureHash).toBe(initialDocHash)
    expect(accepted.documentHash).toBeDefined()

    // 3. Trước ngày hiệu lực (ngày tạo): Job chạy chưa xử lý
    await terminationJob.run(now)
    expect(contracts.get(cId)?.status).toBe('active')
    expect(apartments.get(aptId)?.status).toBe('rented')

    // 4. Đến ngày hiệu lực: Job chạy
    await terminationJob.run(effectiveDate)
    const terminatedContract = contracts.get(cId)
    expect(terminatedContract?.status).toBe('terminated')
    expect(terminatedContract?.terminationRequestId).toBe(req._id.toHexString())
    expect(requests.get(req._id.toHexString())?.status).toBe('effective')

    // Các kỳ unpaid sau ngày hiệu lực chuyển sang waived
    expect(payments.get(pFuture1._id.toHexString())?.status).toBe('waived')
    expect(payments.get(pFuture2._id.toHexString())?.status).toBe('waived')
    expect(payments.get(pPast._id.toHexString())?.status).toBe('paid')

    // Căn hộ KHÔNG nhả ngay tại bước chấm dứt hợp đồng
    expect(apartments.get(aptId)?.status).toBe('rented')

    // 5. Khách dọn ra và hoàn tất biên bản trả nhà -> sau đó nhả căn
    await contractsService.releaseApartmentForContract(terminatedContract!)
    expect(apartments.get(aptId)?.status).toBe('available')
  })

  // --------------------------------------------------------------------------
  // Kịch bản 2: Khách thuê đơn phương có căn cứ LNO 172.3.a (hư hỏng nặng)
  // --------------------------------------------------------------------------
  it('Kịch bản 2: Khách thuê đơn phương có căn cứ LNO 172.3.a, giao nhận thông báo, chủ nhà acknowledge', async () => {
    const aptId = new ObjectId().toHexString()
    apartments.set(aptId, makeApartment(aptId))

    const cId = new ObjectId().toHexString()
    contracts.set(cId, makeContract(cId, aptId))

    const effectiveDate = new Date(Date.now() + 35 * 86_400_000)
    const req = await terminationService.create(
      cId,
      {
        mode: 'unilateral',
        groundCode: 'LNO_172_3_A',
        reason:
          'Bên cho thuê không sửa chữa nhà ở khi tường nứt thấm dột nghiêm trọng',
        effectiveDate,
        idempotencyKey: 'idem-scenario-2',
        confirmSignature: true,
      },
      tenantId,
      false
    )

    expect(req.status).toBe('delivered')
    expect(req.deliveredAt).toBeDefined()
    expect(req.documentHash).toBeDefined()

    // Landlord ghi nhận đã nhận thông báo
    const ack = await terminationService.acknowledge(
      cId,
      req._id.toHexString(),
      landlordId
    )
    expect(ack.response?.kind).toBe('acknowledged')

    // Job xử lý khi tới ngày hiệu lực
    await terminationJob.run(effectiveDate)
    expect(contracts.get(cId)?.status).toBe('terminated')
    expect(apartments.get(aptId)?.status).toBe('rented') // Chưa nhả căn
  })

  // --------------------------------------------------------------------------
  // Kịch bản 3: Khách thuê đơn phương không nêu căn cứ (NO_STATED_GROUND)
  // --------------------------------------------------------------------------
  it('Kịch bản 3: Khách thuê đơn phương không nêu căn cứ (NO_STATED_GROUND - cảnh báo mất cọc)', async () => {
    const aptId = new ObjectId().toHexString()
    apartments.set(aptId, makeApartment(aptId))

    const cId = new ObjectId().toHexString()
    contracts.set(cId, makeContract(cId, aptId))

    const effectiveDate = new Date(Date.now() + 40 * 86_400_000)
    const req = await terminationService.create(
      cId,
      {
        mode: 'unilateral',
        groundCode: 'NO_STATED_GROUND',
        reason:
          'Chuyển công tác đột xuất, chấp nhận mất tiền đặt cọc theo BLDS Điều 328',
        effectiveDate,
        idempotencyKey: 'idem-scenario-3',
        confirmSignature: true,
      },
      tenantId,
      false
    )

    expect(req.status).toBe('delivered')
    expect(req.groundCode).toBe('NO_STATED_GROUND')

    // Job xử lý ngày hiệu lực
    await terminationJob.run(effectiveDate)
    expect(contracts.get(cId)?.status).toBe('terminated')
  })

  // --------------------------------------------------------------------------
  // Kịch bản 4: Chủ nhà đơn phương vì nợ tiền thuê từ 03 tháng trở lên (LNO 172.2.b)
  // --------------------------------------------------------------------------
  it('Kịch bản 4: Chủ nhà đơn phương LNO 172.2.b (không trả tiền thuê từ 03 tháng trở lên)', async () => {
    const aptId = new ObjectId().toHexString()
    apartments.set(aptId, makeApartment(aptId))

    const cId = new ObjectId().toHexString()
    contracts.set(cId, makeContract(cId, aptId))

    const effectiveDate = new Date(Date.now() + 35 * 86_400_000)
    const req = await terminationService.create(
      cId,
      {
        mode: 'unilateral',
        groundCode: 'LNO_172_2_B',
        reason: 'Khách thuê chậm trả tiền thuê tháng 3, 4, 5 không có lý do',
        effectiveDate,
        idempotencyKey: 'idem-scenario-4',
        confirmSignature: true,
      },
      landlordId,
      false
    )

    expect(req.status).toBe('delivered')
    expect(req.initiatorRole).toBe('landlord')
    expect(req.groundCode).toBe('LNO_172_2_B')

    // Job xử lý
    await terminationJob.run(effectiveDate)
    expect(contracts.get(cId)?.status).toBe('terminated')
  })

  // --------------------------------------------------------------------------
  // Kịch bản 5: Bên nhận phản đối -> đưa vào gói bằng chứng tranh chấp
  // --------------------------------------------------------------------------
  it('Kịch bản 5: Bên nhận phản đối đơn phương, ghi nhận phản đối vào gói bằng chứng tranh chấp', async () => {
    const aptId = new ObjectId().toHexString()
    apartments.set(aptId, makeApartment(aptId))

    const cId = new ObjectId().toHexString()
    contracts.set(cId, makeContract(cId, aptId))

    const effectiveDate = new Date(Date.now() + 35 * 86_400_000)
    const req = await terminationService.create(
      cId,
      {
        mode: 'unilateral',
        groundCode: 'LNO_172_3_A',
        reason: 'Chủ nhà không sửa chữa thiết bị',
        effectiveDate,
        idempotencyKey: 'idem-scenario-5',
        confirmSignature: true,
      },
      tenantId,
      false
    )

    // Landlord phản đối kèm lý do
    const objected = await terminationService.object(
      cId,
      req._id.toHexString(),
      {
        note: 'Chủ nhà đã cử thợ vào ngày 02 nhưng khách không mở cửa và không liên lạc lại',
      },
      landlordId
    )

    expect(objected.status).toBe('delivered') // Phản đối KHÔNG chặn hiệu lực
    expect(objected.response?.kind).toBe('objection')
    expect(objected.response?.note).toContain('khách không mở cửa')

    // Thu thập gói chứng cứ: termination request và objection note có mặt
    const contract = contracts.get(cId)!
    contract.terminationRequestId = req._id.toHexString()

    const packageService = new ContractEvidencePackageService()
    const plan = packageService.buildPlan({
      contract: {
        id: cId,
        contractCode: contract.contractCode,
        status: contract.status ?? null,
      },
      viewer: { role: 'landlord' },
      governance: {
        snapshotId: 'snap-1',
        snapshotCode: 'GOV-000001',
        version: 2,
        manifestHash: 'b'.repeat(64),
        components: {
          legalTerms: [{ id: 'terms', version: 1, hash: 'a'.repeat(64) }],
          policySet: [
            { key: 'K', value: '5', unit: '%', hash: 'a'.repeat(64) },
          ],
        },
      },
      projection: {
        expectedHash: 'a'.repeat(64),
        projectedHash: 'a'.repeat(64),
      },
      ledger: { status: 'verified', networkMode: 'fabric' },
      ledgerEvents: [],
      artifact: {
        artifactId: 'art-demo-1',
        revision: 1,
        contentType: 'application/pdf',
        byteLength: 3,
        recordedHash: 'a'.repeat(64),
        computedHash: 'a'.repeat(64),
      },
      termination: {
        requestId: req._id.toHexString(),
        mode: req.mode,
        groundCode: req.groundCode,
        effectiveDate: req.effectiveDate,
        deliveredAt: req.deliveredAt,
        status: objected.status,
        response: objected.response,
        documentHash: req.documentHash,
      },
    })
    const terminationEntry = plan
      .orderedEntries()
      .find(e => e.path === 'evidence/termination.json')
    expect(terminationEntry).toBeDefined()
    const content =
      (terminationEntry as any).source?.content ??
      (terminationEntry as any).data?.toString('utf-8')
    const parsed = JSON.parse(content)
    expect(parsed.groundCode).toBe('LNO_172_3_A')
    expect(parsed.response.kind).toBe('objection')
    expect(parsed.response.note).toContain('khách không mở cửa')
  })

  // --------------------------------------------------------------------------
  // Kịch bản 6: Chấm dứt khách quan do thu hồi nhà ở (LNO 171.2.c) qua staff
  // --------------------------------------------------------------------------
  it('Kịch bản 6: Staff chấm dứt khách quan (LNO 171.2.c), không nhả căn ngay, nhả sau khi trả nhà', async () => {
    const aptId = new ObjectId().toHexString()
    apartments.set(aptId, makeApartment(aptId))

    const cId = new ObjectId().toHexString()
    const contract = makeContract(cId, aptId)
    contracts.set(cId, contract)

    // Staff gọi endpoint terminateContract khách quan
    await contractsService.terminateContract(contract, 'staff-001', {
      reasonCode: 'LNO_171_2_C',
      reason:
        'Nhà nước thu hồi đất/nhà ở phục vụ công ích theo Điều 171.2.c Luật Nhà ở 2023',
      idempotencyKey: 'staff-idem-6',
    })

    expect(contract.status).toBe('terminated')
    expect(contract.terminationReasonCode).toBe('LNO_171_2_C')
    expect(apartments.get(aptId)?.status).toBe('rented') // Chưa nhả căn!

    // Sau khi hoàn tất biên bản trả nhà -> nhả căn
    await contractsService.releaseApartmentForContract(contract)
    expect(apartments.get(aptId)?.status).toBe('available')
  })
})
