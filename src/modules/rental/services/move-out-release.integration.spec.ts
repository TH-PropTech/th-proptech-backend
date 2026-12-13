import { ObjectId } from 'mongodb'
import type { Contract } from '../../contracts/schemas/contract.schema'
import type { ContractTerminationRequest } from '../../contracts/schemas/contract-termination-request.schema'
import { ContractTerminationJob } from '../../jobs/jobs/contract-termination.job'
import type { DepositSettlementStatement } from '../schemas/deposit-settlement-statement.schema'
import type { MoveInSettlement } from '../schemas/move-in-settlement.schema'
import type { MoveOutHandover } from '../schemas/move-out-handover.schema'
import { DepositSettlementStatementsService } from './deposit-settlement-statements.service'
import { MoveOutHandoversService } from './move-out-handovers.service'
import {
  STORAGE_BASE,
  createMemoryRepo,
  createStorage,
  createSupportMock,
} from './move-out.fixtures'

const CONTRACT_ID = new ObjectId()
const CID = CONTRACT_ID.toHexString()
const REQUEST_ID = new ObjectId()
// Ngày hiệu lực 01/03/2030 (giờ Việt Nam); job chạy 02/03 lúc 01:00.
const EFFECTIVE = new Date('2030-02-28T17:00:00.000Z')
const JOB_RUN = new Date('2030-03-01T18:00:00.000Z')

const HANDOVER_INPUT = {
  handedBackAt: '2030-03-02T09:00:00.000Z',
  electricity: 220,
  water: 80,
  keyCount: 2,
  meterPhotos: {
    electricity: [`${STORAGE_BASE}/apartments/dien.jpg`],
    water: [`${STORAGE_BASE}/apartments/nuoc.png`],
  },
}

/**
 * Luồng: khách đơn phương chấm dứt → đến ngày hiệu lực → chủ nhà ghi biên bản →
 * căn `available` → khách tranh chấp biên bản → căn vẫn `available` → bảng khấu trừ
 * bị chặn cho đến khi biên bản `completed`.
 */
describe('move-out release after a unilateral termination (new template)', () => {
  it('reopens the apartment on record and keeps it open through a dispute', async () => {
    const contract = {
      _id: CONTRACT_ID,
      contractCode: 'HD-1',
      tenantId: 'tenant',
      landlordId: 'landlord',
      status: 'active',
      deposit: 10_000_000,
      monthlyRent: 6_000_000,
      packageSnapshot: { moveOutPolicy: { responseDays: 5 } },
      contractTemplateRef: {
        key: 'VN_INDIVIDUAL_RESIDENTIAL_LEASE',
        version: 9,
        contentHash: 'h',
        moveOutReleaseOnRecord: true,
      },
    } as unknown as Contract
    const apartment = { status: 'rented' }
    const contractRepo = {
      findOne: jest.fn().mockResolvedValue(contract),
      find: jest.fn().mockResolvedValue([contract]),
      update: jest.fn(),
    }
    const contractsService = {
      // Chấm dứt như ContractsService.applyTermination khi chưa có biên bản: không nhả căn.
      applyTermination: jest.fn(
        (
          target: Contract,
          input: { terminationRequestId: string; effectiveAt: Date }
        ) => {
          target.status = 'terminated'
          target.terminationRequestId = input.terminationRequestId
          target.terminationEffectiveAt = input.effectiveAt
          return Promise.resolve(target)
        }
      ),
      releaseApartmentForContract: jest.fn(() => {
        apartment.status = 'available'
        return Promise.resolve()
      }),
    }
    const request = {
      _id: REQUEST_ID,
      contractId: CID,
      mode: 'unilateral',
      initiatorId: 'tenant',
      counterpartyId: 'landlord',
      groundCode: 'NO_STATED_GROUND',
      reason: 'Chuyển nơi ở',
      effectiveDate: EFFECTIVE,
      status: 'delivered',
    } as unknown as ContractTerminationRequest
    const requestRepo = {
      find: jest.fn(({ where }: { where: { status: unknown } }) =>
        Promise.resolve(where.status === 'effective' ? [] : [request])
      ),
      save: jest.fn((row: unknown) => Promise.resolve(row)),
    }
    const handoverRepo = createMemoryRepo<MoveOutHandover>()
    const settlementRepo = createMemoryRepo<MoveInSettlement>([
      {
        contractId: CID,
        handover: {
          completedAt: new Date('2029-03-01T00:00:00.000Z'),
          handedOverAt: new Date('2029-03-01T00:00:00.000Z'),
          inventoryItems: [],
        },
      },
    ] as unknown as MoveInSettlement[])
    const support = createSupportMock(true)
    const job = new ContractTerminationJob(
      contractRepo as never,
      requestRepo as never,
      { find: jest.fn().mockResolvedValue([]), save: jest.fn() } as never,
      contractsService as never,
      undefined,
      handoverRepo as never,
      settlementRepo as never
    )
    const handovers = new MoveOutHandoversService(
      handoverRepo as never,
      contractRepo as never,
      settlementRepo as never,
      support as never,
      undefined,
      contractsService as never
    )
    const statements = new DepositSettlementStatementsService(
      createMemoryRepo<DepositSettlementStatement>() as never,
      contractRepo as never,
      handoverRepo as never,
      support as never,
      createStorage()
    )

    await job.run(JOB_RUN)
    expect(contract.status).toBe('terminated')
    expect(request.status).toBe('effective')
    expect(apartment.status).toBe('rented')

    const recorded = await handovers.record(
      CID,
      'landlord',
      HANDOVER_INPUT,
      new Date('2030-03-02T10:00:00.000Z')
    )
    expect(recorded.status).toBe('recorded')
    expect(apartment.status).toBe('available')

    await handovers.dispute(
      CID,
      'tenant',
      'Chỉ số điện sai',
      new Date('2030-03-03T00:00:00.000Z')
    )
    expect(apartment.status).toBe('available')
    expect(contractsService.releaseApartmentForContract).toHaveBeenCalledTimes(
      1
    )

    await expect(
      statements.saveDraft(CID, 'landlord', [
        {
          reason: 'Tiền thuê thời gian chậm trả nhà (1 ngày)',
          amount: 200_000,
        },
      ])
    ).rejects.toThrow('MOVE_OUT_HANDOVER_NOT_COMPLETED')
  })
})
