import { ConflictException, ForbiddenException } from '@nestjs/common'
import { ObjectId } from 'mongodb'
import type { Contract } from '../../contracts/schemas/contract.schema'
import type { MoveInSettlement } from '../schemas/move-in-settlement.schema'
import type { MoveOutHandover } from '../schemas/move-out-handover.schema'
import { DepositSettlementStatementsService } from './deposit-settlement-statements.service'
import {
  STORAGE_BASE,
  createMemoryRepo,
  createStorage,
  createSupportMock,
} from './move-out.fixtures'

const CONTRACT_ID = new ObjectId()
const CID = CONTRACT_ID.toHexString()
const photo = (name: string): string => `${STORAGE_BASE}/apartments/${name}.jpg`

function setup(
  options: {
    utilityRates?: Contract['utilityRates']
    moveOutStatus?: MoveOutHandover['status'] | null
    moveInMeter?: { electricity: number; water: number } | null
    contract?: Partial<Contract>
    handedBackAt?: Date
  } = {}
): DepositSettlementStatementsService {
  const contract = {
    _id: CONTRACT_ID,
    tenantId: 'tenant',
    landlordId: 'landlord',
    deposit: 10_000_000,
    packageSnapshot: { moveOutPolicy: { responseDays: 4 } },
    utilityRates:
      options.utilityRates === undefined
        ? {
            electricityPerKwh: 3500,
            waterPerM3: 20000,
            serviceFeeMonthly: 200000,
          }
        : options.utilityRates,
    monthlyRent: 6_000_000,
    ...options.contract,
  } as unknown as Contract
  const handoverRepo = createMemoryRepo<MoveOutHandover>(
    options.moveOutStatus === null
      ? []
      : ([
          {
            contractId: CID,
            status: options.moveOutStatus ?? 'completed',
            handedBackAt:
              options.handedBackAt ?? new Date('2030-03-11T02:00:00.000Z'),
            meterReadings: { electricity: 1450, water: 46 },
            meterPhotos: {
              electricity: [photo('out-e')],
              water: [photo('out-w')],
            },
          },
        ] as unknown as MoveOutHandover[])
  )
  const settlementRepo = createMemoryRepo<MoveInSettlement>([
    {
      contractId: CID,
      handover: {
        completedAt: new Date(),
        ...(options.moveInMeter === null
          ? {}
          : {
              meterReadings: options.moveInMeter ?? {
                electricity: 1200,
                water: 40,
              },
            }),
        meterPhotos: { electricity: [photo('in-e')], water: [photo('in-w')] },
      },
    },
  ] as unknown as MoveInSettlement[])
  return new DepositSettlementStatementsService(
    createMemoryRepo() as never,
    { findOne: jest.fn().mockResolvedValue(contract) } as never,
    handoverRepo as never,
    createSupportMock(true) as never,
    createStorage(true),
    settlementRepo as never
  )
}

describe('DepositSettlementStatementsService utility suggestions', () => {
  it('suggests electricity, water and service lines from the readings and rates', async () => {
    const result = await setup().suggestUtilityLines(CID, 'landlord', 2)
    expect(result.lines.map(line => [line.kind, line.amount])).toEqual([
      ['electricity', 875_000],
      ['water', 120_000],
      ['service', 400_000],
    ])
    expect(result.lines[0]!.evidenceUrls).toEqual([
      photo('in-e'),
      photo('out-e'),
    ])
    expect(result.notes).toEqual([])
  })

  it('suggests no meter lines when the move-in readings are missing', async () => {
    const result = await setup({ moveInMeter: null }).suggestUtilityLines(
      CID,
      'landlord'
    )
    expect(result.lines).toEqual([])
    expect(result.notes).toContain('NO_MOVE_IN_READINGS')
  })

  it('reports missing rates instead of inventing prices', async () => {
    const result = await setup({ utilityRates: null }).suggestUtilityLines(
      CID,
      'landlord'
    )
    expect(result).toEqual({ lines: [], notes: ['NO_RATES'] })
  })

  it('only lets the landlord ask and only after the move-out handover completed', async () => {
    await expect(
      setup().suggestUtilityLines(CID, 'tenant')
    ).rejects.toBeInstanceOf(ForbiddenException)
    await expect(
      setup({ moveOutStatus: 'recorded' }).suggestUtilityLines(CID, 'landlord')
    ).rejects.toBeInstanceOf(ConflictException)
    await expect(
      setup({ moveOutStatus: null }).suggestUtilityLines(CID, 'landlord')
    ).rejects.toBeInstanceOf(ConflictException)
  })

  it('persists the meter-suggestion source on saved lines and leaves manual lines unchanged', async () => {
    const repo = createMemoryRepo()
    const service = new DepositSettlementStatementsService(
      repo as never,
      {
        findOne: jest.fn().mockResolvedValue({
          _id: CONTRACT_ID,
          tenantId: 'tenant',
          landlordId: 'landlord',
          deposit: 10_000_000,
          packageSnapshot: { moveOutPolicy: { responseDays: 4 } },
        }),
      } as never,
      createMemoryRepo([
        { contractId: CID, status: 'completed' },
      ] as unknown as MoveOutHandover[]) as never,
      createSupportMock(true) as never,
      createStorage(true)
    )
    const saved = await service.saveDraft(CID, 'landlord', [
      {
        reason: 'Tiền điện',
        amount: 875_000,
        evidenceUrls: [photo('in-e')],
        source: 'meter-suggestion',
      },
      { reason: 'Sơn tường', amount: 100_000 },
    ])
    expect(saved.lines[0]!.source).toBe('meter-suggestion')
    expect('source' in saved.lines[1]!).toBe(false)
  })

  it('persists an overstay suggestion but still caps the total at the deposit', async () => {
    const service = new DepositSettlementStatementsService(
      createMemoryRepo() as never,
      {
        findOne: jest.fn().mockResolvedValue({
          _id: CONTRACT_ID,
          tenantId: 'tenant',
          landlordId: 'landlord',
          deposit: 3_000_000,
          packageSnapshot: { moveOutPolicy: { responseDays: 4 } },
        }),
      } as never,
      createMemoryRepo([
        { contractId: CID, status: 'completed' },
      ] as unknown as MoveOutHandover[]) as never,
      createSupportMock(true) as never,
      createStorage(true)
    )
    const overstay = {
      reason: 'Tiền thuê thời gian chậm trả nhà (10 ngày)',
      amount: 2_000_000,
      source: 'overstay-rent-suggestion' as const,
    }
    await expect(
      service.saveDraft(CID, 'landlord', [
        overstay,
        { reason: 'Sơn tường', amount: 1_500_000 },
      ])
    ).rejects.toThrow('STATEMENT_DEDUCTION_EXCEEDS_DEPOSIT')
    const saved = await service.saveDraft(CID, 'landlord', [overstay])
    expect(saved.lines[0]!.source).toBe('overstay-rent-suggestion')
  })

  describe('overstay rent', () => {
    const TERMINATED = {
      status: 'terminated',
      terminationRequestId: 'req-1',
      terminationEffectiveAt: new Date('2030-02-28T17:00:00.000Z'),
    } as const

    it('adds a late-return line for a contract terminated through a request', async () => {
      const result = await setup({ contract: TERMINATED }).suggestUtilityLines(
        CID,
        'landlord'
      )
      expect(result.lines.at(-1)).toMatchObject({
        kind: 'overstay-rent',
        amount: 2_000_000,
        source: 'overstay-rent-suggestion',
      })
    })

    it('adds it even when the contract has no utility rates', async () => {
      const result = await setup({
        contract: TERMINATED,
        utilityRates: null,
      }).suggestUtilityLines(CID, 'landlord')
      expect(result.lines.map(line => line.kind)).toEqual(['overstay-rent'])
      expect(result.notes).toEqual(['NO_RATES'])
    })

    it('adds nothing when the apartment was returned on time', async () => {
      const result = await setup({
        contract: TERMINATED,
        handedBackAt: new Date('2030-03-01T03:00:00.000Z'),
      }).suggestUtilityLines(CID, 'landlord')
      expect(result.lines.map(line => line.kind)).not.toContain('overstay-rent')
    })

    it('adds nothing for a contract that was not terminated', async () => {
      const result = await setup().suggestUtilityLines(CID, 'landlord')
      expect(result.lines.map(line => line.kind)).not.toContain('overstay-rent')
    })
  })
})
