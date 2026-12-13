/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return , @typescript-eslint/require-await */
import { ObjectId } from 'mongodb'
import { CronExpression } from '@nestjs/schedule'
import { ContractTerminationJob } from './contract-termination.job'
import type { Contract } from '../../contracts/schemas/contract.schema'
import type { ContractTerminationRequest } from '../../contracts/schemas/contract-termination-request.schema'
import type { Payment } from '../../payments/schemas/payment.schema'

describe('ContractTerminationJob', () => {
  let job: ContractTerminationJob
  let mockContractRepo: any
  let mockRequestRepo: any
  let mockPaymentRepo: any
  let mockContractsService: any
  let mockNotificationsService: any

  const contractId = new ObjectId().toHexString()
  const requestId = new ObjectId().toHexString()
  const tenantId = 'tenant-1'
  const landlordId = 'landlord-1'

  beforeEach(() => {
    mockContractRepo = {
      findOne: vi.fn(),
      save: vi.fn(),
    }
    mockRequestRepo = {
      find: vi.fn(),
      save: vi.fn().mockImplementation(async r => r),
    }
    mockPaymentRepo = {
      find: vi.fn(),
      save: vi.fn().mockImplementation(async p => p),
    }
    mockContractsService = {
      applyTermination: vi.fn(),
    }
    mockNotificationsService = {
      createNotification: vi.fn().mockResolvedValue(undefined),
    }

    job = new ContractTerminationJob(
      mockContractRepo,
      mockRequestRepo,
      mockPaymentRepo,
      mockContractsService,
      mockNotificationsService
    )
  })

  it('has correct name and cron schedule', () => {
    expect(job.name).toBe('contract-termination-effective')
    expect(job.cron).toBe(CronExpression.EVERY_DAY_AT_1AM)
  })

  it('processes due termination requests, terminates contracts, waives future unpaid rent, and marks request effective', async () => {
    const effectiveDate = new Date('2026-11-10T00:00:00Z')
    const today = new Date('2026-11-10T08:00:00Z')

    const request: ContractTerminationRequest = {
      _id: new ObjectId(requestId),
      contractId,
      mode: 'unilateral',
      initiatorId: tenantId,
      counterpartyId: landlordId,
      groundCode: 'LNO_172_3_A',
      reason: 'Hu hong nang',
      effectiveDate,
      status: 'delivered',
    } as unknown as ContractTerminationRequest

    mockRequestRepo.find.mockResolvedValue([request])

    const contract: Contract = {
      _id: new ObjectId(contractId),
      contractCode: 'HD-001',
      status: 'active',
      tenantId,
      landlordId,
    } as unknown as Contract

    mockContractRepo.findOne.mockResolvedValue(contract)

    const pastPayment: Payment = {
      _id: new ObjectId(),
      contractId,
      status: 'unpaid',
      dueDate: new Date('2026-11-05T00:00:00Z'), // dueDate <= effectiveDate
    } as unknown as Payment

    const futurePayment: Payment = {
      _id: new ObjectId(),
      contractId,
      status: 'unpaid',
      dueDate: new Date('2026-11-20T00:00:00Z'), // dueDate > effectiveDate
    } as unknown as Payment

    mockPaymentRepo.find.mockResolvedValue([pastPayment, futurePayment])

    const processed = await job.run(today)
    expect(processed).toBe(1)

    // 1. Contract terminated via applyTermination (without releasing apartment)
    expect(mockContractsService.applyTermination).toHaveBeenCalledWith(
      contract,
      expect.objectContaining({
        actorId: tenantId,
        reasonCode: 'LNO_172_3_A',
        terminationRequestId: requestId,
      })
    )

    // 2. Future payment waived, past unpaid payment kept untouched
    expect(futurePayment.status).toBe('waived')
    expect(pastPayment.status).toBe('unpaid')
    expect(mockPaymentRepo.save).toHaveBeenCalledWith(futurePayment)
    expect(mockPaymentRepo.save).not.toHaveBeenCalledWith(pastPayment)

    // 3. Request marked as effective
    expect(request.status).toBe('effective')
    expect(mockRequestRepo.save).toHaveBeenCalledWith(request)

    // 4. Notifications sent to both parties
    expect(mockNotificationsService.createNotification).toHaveBeenCalledTimes(2)
  })

  it('also terminates a contract that was signed by both parties but never paid the deposit', async () => {
    const request = {
      _id: new ObjectId(requestId),
      contractId,
      mode: 'agreement',
      initiatorId: tenantId,
      counterpartyId: landlordId,
      groundCode: 'MUTUAL',
      reason: 'Hai bên thỏa thuận',
      effectiveDate: new Date('2026-11-10T00:00:00Z'),
      status: 'accepted',
    } as unknown as ContractTerminationRequest
    mockRequestRepo.find.mockResolvedValue([request])
    const contract = {
      _id: new ObjectId(contractId),
      status: 'fully-signed-pending-deposit',
      signedByTenant: true,
      signedByLandlord: true,
      tenantId,
      landlordId,
    } as unknown as Contract
    mockContractRepo.findOne.mockResolvedValue(contract)
    mockPaymentRepo.find.mockResolvedValue([])

    const processed = await job.run(new Date('2026-11-10T08:00:00Z'))

    expect(processed).toBe(1)
    expect(mockContractsService.applyTermination).toHaveBeenCalledWith(
      contract,
      expect.objectContaining({ terminationRequestId: requestId })
    )
    expect(request.status).toBe('effective')
  })

  it('skips requests whose effectiveDate is in the future', async () => {
    const futureDate = new Date('2026-11-20T00:00:00Z')
    const today = new Date('2026-11-10T08:00:00Z')

    const request: ContractTerminationRequest = {
      _id: new ObjectId(requestId),
      contractId,
      effectiveDate: futureDate,
      status: 'accepted',
    } as unknown as ContractTerminationRequest

    mockRequestRepo.find.mockResolvedValue([request])

    const processed = await job.run(today)
    expect(processed).toBe(0)
    expect(mockContractsService.applyTermination).not.toHaveBeenCalled()
  })

  it('is idempotent when re-run on already terminated contract with same terminationRequestId', async () => {
    const effectiveDate = new Date('2026-11-10T00:00:00Z')
    const today = new Date('2026-11-10T08:00:00Z')

    const request: ContractTerminationRequest = {
      _id: new ObjectId(requestId),
      contractId,
      effectiveDate,
      status: 'accepted',
      initiatorId: tenantId,
      counterpartyId: landlordId,
    } as unknown as ContractTerminationRequest

    mockRequestRepo.find.mockResolvedValue([request])

    const contract: Contract = {
      _id: new ObjectId(contractId),
      contractCode: 'HD-001',
      status: 'terminated',
      terminationRequestId: requestId,
    } as unknown as Contract

    mockContractRepo.findOne.mockResolvedValue(contract)
    mockPaymentRepo.find.mockResolvedValue([])

    const processed = await job.run(today)
    expect(processed).toBe(1)
    // Does not call applyTermination again since contract is already terminated with same requestId
    expect(mockContractsService.applyTermination).not.toHaveBeenCalled()
    expect(request.status).toBe('effective')
  })

  it('keeps processing other requests when one request throws', async () => {
    const today = new Date('2026-11-10T08:00:00Z')
    const effectiveDate = new Date('2026-11-10T00:00:00Z')
    const otherContractId = new ObjectId().toHexString()
    const otherRequestId = new ObjectId().toHexString()

    const failing = {
      _id: new ObjectId(requestId),
      contractId,
      mode: 'unilateral',
      initiatorId: tenantId,
      counterpartyId: landlordId,
      groundCode: 'LNO_172_3_A',
      reason: 'x',
      effectiveDate,
      status: 'delivered',
    } as unknown as ContractTerminationRequest
    const healthy = {
      ...failing,
      _id: new ObjectId(otherRequestId),
      contractId: otherContractId,
    }
    mockRequestRepo.find.mockResolvedValue([failing, healthy])

    mockContractRepo.findOne.mockImplementation(
      async ({ where }: { where: { _id: ObjectId } }) =>
        ({
          _id: where._id,
          contractCode: 'HD',
          status: 'active',
        }) as unknown as Contract
    )
    mockContractsService.applyTermination
      .mockRejectedValueOnce(new Error('ledger down'))
      .mockResolvedValueOnce(undefined)
    mockPaymentRepo.find.mockResolvedValue([])

    const processed = await job.run(today)

    expect(processed).toBe(1)
    expect(failing.status).toBe('delivered')
    expect(healthy.status).toBe('effective')
  })

  it.each(['completed', 'cancelled'])(
    'cancels the request without waiving payments when the contract is %s',
    async status => {
      const today = new Date('2026-11-10T08:00:00Z')
      const request = {
        _id: new ObjectId(requestId),
        contractId,
        mode: 'unilateral',
        initiatorId: tenantId,
        counterpartyId: landlordId,
        groundCode: 'LNO_172_3_A',
        reason: 'x',
        effectiveDate: new Date('2026-11-10T00:00:00Z'),
        status: 'delivered',
      } as unknown as ContractTerminationRequest
      mockRequestRepo.find.mockResolvedValue([request])
      mockContractRepo.findOne.mockResolvedValue({
        _id: new ObjectId(contractId),
        status,
      })

      const processed = await job.run(today)

      expect(processed).toBe(0)
      expect(request.status).toBe('cancelled')
      expect(mockContractsService.applyTermination).not.toHaveBeenCalled()
      expect(mockPaymentRepo.find).not.toHaveBeenCalled()
    }
  )

  it('is a no-op when staff termination already cancelled the request (not returned by the open-status query)', async () => {
    mockRequestRepo.find.mockResolvedValue([])

    await expect(job.run(new Date('2026-11-10T08:00:00Z'))).resolves.toBe(0)

    expect(mockContractRepo.findOne).not.toHaveBeenCalled()
    expect(mockRequestRepo.save).not.toHaveBeenCalled()
    expect(mockContractsService.applyTermination).not.toHaveBeenCalled()
  })

  it('cancels a leftover request when the contract was terminated by staff (null pointer)', async () => {
    const request = {
      _id: new ObjectId(requestId),
      contractId,
      effectiveDate: new Date('2026-11-10T00:00:00Z'),
      status: 'delivered',
    } as unknown as ContractTerminationRequest
    mockRequestRepo.find.mockResolvedValue([request])
    mockContractRepo.findOne.mockResolvedValue({
      _id: new ObjectId(contractId),
      status: 'terminated',
      terminationRequestId: null,
    })

    await expect(job.run(new Date('2026-11-10T08:00:00Z'))).resolves.toBe(0)

    expect(request.status).toBe('cancelled')
    expect(mockPaymentRepo.find).not.toHaveBeenCalled()
  })
})

describe('ContractTerminationJob move-out overdue notice', () => {
  const contractId = new ObjectId().toHexString()
  const requestId = new ObjectId()
  const NOW = new Date('2026-11-12T08:00:00Z')

  function setup(options: {
    contract?: Record<string, unknown>
    handover?: unknown
    moveIn?: unknown
    notifiedAt?: Date | null
    effectiveDate?: Date
  }): {
    job: ContractTerminationJob
    request: ContractTerminationRequest
    requestRepo: {
      find: ReturnType<typeof vi.fn>
      save: ReturnType<typeof vi.fn>
    }
    notifications: { createNotification: ReturnType<typeof vi.fn> }
  } {
    const request = {
      _id: requestId,
      contractId,
      effectiveDate: options.effectiveDate ?? new Date('2026-11-10T00:00:00Z'),
      status: 'effective',
      moveOutOverdueNotifiedAt: options.notifiedAt ?? null,
    } as unknown as ContractTerminationRequest
    const requestRepo = {
      find: vi.fn(async ({ where }: any) =>
        where.status === 'effective' && !request.moveOutOverdueNotifiedAt
          ? [request]
          : []
      ),
      save: vi.fn(async (r: unknown) => r),
    }
    const contractRepo = {
      findOne: vi.fn().mockResolvedValue({
        _id: new ObjectId(contractId),
        contractCode: 'HD-9',
        status: 'terminated',
        terminationRequestId: requestId.toHexString(),
        tenantId: 'tenant-1',
        landlordId: 'landlord-1',
        ...options.contract,
      }),
    }
    const notifications = {
      createNotification: vi.fn().mockResolvedValue(undefined),
    }
    const job = new ContractTerminationJob(
      contractRepo as any,
      requestRepo as any,
      { find: vi.fn() } as any,
      { applyTermination: vi.fn() } as any,
      notifications as any,
      { findOne: vi.fn().mockResolvedValue(options.handover ?? null) } as any,
      {
        findOne: vi
          .fn()
          .mockResolvedValue(
            options.moveIn ?? { handover: { completedAt: NOW } }
          ),
      } as any
    )
    return { job, request, requestRepo, notifications }
  }

  it('notifies both parties once when there is no handover and no returned notice', async () => {
    const { job, request, notifications } = setup({})
    await job.run(NOW)
    expect(notifications.createNotification).toHaveBeenCalledTimes(2)
    expect(notifications.createNotification).toHaveBeenCalledWith(
      'tenant-1',
      'Quá hạn trả nhà',
      expect.stringContaining('tiền thuê cho thời gian chậm trả'),
      expect.any(String),
      expect.objectContaining({ contractId })
    )
    expect(request.moveOutOverdueNotifiedAt).toBeInstanceOf(Date)

    await job.run(NOW)
    expect(notifications.createNotification).toHaveBeenCalledTimes(2)
  })

  it('does not notify again once already notified', async () => {
    const { job, notifications } = setup({ notifiedAt: new Date() })
    await job.run(NOW)
    expect(notifications.createNotification).not.toHaveBeenCalled()
  })

  it('does not notify when the tenant reported the apartment returned', async () => {
    const { job, notifications } = setup({
      contract: { moveOutReturnNotice: { returnedAt: NOW } },
    })
    await job.run(NOW)
    expect(notifications.createNotification).not.toHaveBeenCalled()
  })

  it('does not notify when a handover is recorded or the tenant never moved in', async () => {
    const withHandover = setup({ handover: { status: 'recorded' } })
    await withHandover.job.run(NOW)
    expect(withHandover.notifications.createNotification).not.toHaveBeenCalled()

    const beforeMoveIn = setup({ moveIn: { handover: null } })
    await beforeMoveIn.job.run(NOW)
    expect(beforeMoveIn.notifications.createNotification).not.toHaveBeenCalled()
  })

  it('waits until the day after the effective date', async () => {
    const { job, notifications } = setup({
      effectiveDate: new Date('2026-11-12T00:00:00Z'),
    })
    await job.run(NOW)
    expect(notifications.createNotification).not.toHaveBeenCalled()
  })
})
