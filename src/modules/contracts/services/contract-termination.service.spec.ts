/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return , @typescript-eslint/require-await, @typescript-eslint/explicit-function-return-type */
import { ObjectId } from 'mongodb'
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common'
import { ContractTerminationService } from './contract-termination.service'
import type { Contract } from '../schemas/contract.schema'
import type { ContractTerminationRequest } from '../schemas/contract-termination-request.schema'

describe('ContractTerminationService', () => {
  let service: ContractTerminationService
  let mockContractRepo: any
  let mockRequestRepo: any
  let mockContractsService: any
  let mockLedgerOutbox: any
  let mockNotifications: any
  let mockPaymentRepo: any

  const contractId = new ObjectId().toHexString()
  const tenantId = 'tenant-123'
  const landlordId = 'landlord-456'
  const strangerId = 'stranger-789'

  let activeContract: Contract

  beforeEach(() => {
    activeContract = {
      _id: new ObjectId(contractId),
      contractCode: 'HD-TEST-001',
      status: 'active',
      ledgerStatus: 'pending',
      tenantId,
      landlordId,
      propertyId: new ObjectId().toHexString(),
      propertyTitle: 'Căn hộ River Park',
      propertyAddress: '123 Nguyễn Hữu Thọ',
      tenantName: 'Trần Khách',
      landlordName: 'Nguyễn Chủ',
      terminationNoticeDays: 30,
      startDate: new Date('2026-01-01'),
      endDate: new Date('2030-01-01'),
      terminationRequestId: null,
      terminationEffectiveAt: null,
    } as unknown as Contract

    mockContractRepo = {
      findOne: vi.fn().mockImplementation(async ({ where }) => {
        if (where._id.toHexString() === contractId) return activeContract
        return null
      }),
      save: vi.fn().mockImplementation(async c => c),
    }

    mockRequestRepo = {
      find: vi.fn().mockResolvedValue([]),
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation(dto => ({
        ...dto,
        _id: new ObjectId(),
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
      save: vi.fn().mockImplementation(async r => r),
    }

    mockContractsService = {
      applyTermination: vi.fn(),
      releaseApartmentForContract: vi.fn(),
    }

    mockLedgerOutbox = {
      enqueue: vi.fn().mockResolvedValue(undefined),
    }

    mockNotifications = {
      createNotification: vi.fn().mockResolvedValue(undefined),
    }

    mockPaymentRepo = {
      find: vi.fn().mockResolvedValue([]),
      save: vi.fn().mockImplementation(async p => p),
    }

    service = new ContractTerminationService(
      mockContractRepo,
      mockRequestRepo,
      mockContractsService,
      mockLedgerOutbox,
      mockNotifications,
      mockPaymentRepo
    )
  })

  describe('getGrounds', () => {
    it('returns grounds for tenant', async () => {
      const grounds = await service.getGrounds(contractId, tenantId, false)
      expect(grounds.some(g => g.code === 'LNO_172_3_A')).toBe(true)
      expect(grounds.some(g => g.code === 'LNO_172_2_B')).toBe(false)
    })

    it('returns grounds for landlord', async () => {
      const grounds = await service.getGrounds(contractId, landlordId, false)
      expect(grounds.some(g => g.code === 'LNO_172_2_B')).toBe(true)
      expect(grounds.some(g => g.code === 'LNO_172_3_A')).toBe(false)
    })

    it('throws 403 for stranger', async () => {
      await expect(
        service.getGrounds(contractId, strangerId, false)
      ).rejects.toThrow(ForbiddenException)
    })
  })

  describe('getRequests', () => {
    it('returns requests sorted newest first', async () => {
      const req1 = { _id: new ObjectId(), createdAt: new Date('2026-11-01') }
      mockRequestRepo.find.mockResolvedValue([req1])

      const result = await service.getRequests(contractId, tenantId, false)
      expect(result).toHaveLength(1)
      expect(mockRequestRepo.find).toHaveBeenCalledWith({
        where: { contractId },
        order: { createdAt: 'DESC' },
      })
    })

    it('throws 403 for stranger', async () => {
      await expect(
        service.getRequests(contractId, strangerId, false)
      ).rejects.toThrow(ForbiddenException)
    })
  })

  describe('create', () => {
    it('throws 409 if contract is not active', async () => {
      activeContract.status = 'terminated'
      await expect(
        service.create(
          contractId,
          {
            mode: 'agreement',
            groundCode: 'MUTUAL',
            reason: 'Test',
            effectiveDate: new Date('2026-12-01'),
            idempotencyKey: 'idemp-1',
            confirmSignature: true,
          },
          tenantId,
          false
        )
      ).rejects.toThrow(ConflictException)
    })

    const proposal = {
      mode: 'agreement' as const,
      groundCode: 'MUTUAL' as const,
      reason: 'Hai bên thỏa thuận',
      effectiveDate: new Date(),
      idempotencyKey: 'idemp-signed',
      confirmSignature: true,
    }

    it('lets either party open a termination once both signed but the deposit is unpaid', async () => {
      Object.assign(activeContract, {
        status: 'fully-signed-pending-deposit',
        signedByTenant: true,
        signedByLandlord: true,
      })

      const request = await service.create(
        contractId,
        proposal,
        tenantId,
        false
      )

      expect(request.status).toBe('pending-counterparty')
    })

    it('keeps a contract signed by only one party cancel-only (409)', async () => {
      Object.assign(activeContract, {
        status: 'awaiting-signature',
        signedByTenant: true,
        signedByLandlord: false,
      })

      await expect(
        service.create(contractId, proposal, tenantId, false)
      ).rejects.toThrow('CONTRACT_TERMINATION_REQUIRES_ACTIVE')
    })

    it('throws 403 if stranger tries to create', async () => {
      await expect(
        service.create(
          contractId,
          {
            mode: 'agreement',
            groundCode: 'MUTUAL',
            reason: 'Test',
            effectiveDate: new Date('2026-12-01'),
            idempotencyKey: 'idemp-1',
            confirmSignature: true,
          },
          strangerId,
          false
        )
      ).rejects.toThrow(ForbiddenException)
    })

    it('throws 409 if another request is already OPEN', async () => {
      const openReq = {
        _id: new ObjectId(),
        status: 'delivered',
        idempotencyKey: 'different-key',
      }
      mockRequestRepo.find.mockResolvedValue([openReq])

      await expect(
        service.create(
          contractId,
          {
            mode: 'agreement',
            groundCode: 'MUTUAL',
            reason: 'Test',
            effectiveDate: new Date('2026-12-01'),
            idempotencyKey: 'idemp-2',
            confirmSignature: true,
          },
          tenantId,
          false
        )
      ).rejects.toThrow(ConflictException)
    })

    it('returns existing request on idempotent replay with same idempotencyKey', async () => {
      const openReq = {
        _id: new ObjectId(),
        status: 'delivered',
        idempotencyKey: 'same-key',
      }
      mockRequestRepo.find.mockResolvedValue([openReq])

      const res = await service.create(
        contractId,
        {
          mode: 'unilateral',
          groundCode: 'LNO_172_3_A',
          reason: 'Test',
          effectiveDate: new Date('2026-12-01'),
          idempotencyKey: 'same-key',
          confirmSignature: true,
        },
        tenantId,
        false
      )
      expect(res).toBe(openReq)
    })

    it('throws 400 when unilateral ground is not allowed for role', async () => {
      await expect(
        service.create(
          contractId,
          {
            mode: 'unilateral',
            groundCode: 'LNO_172_2_B', // landlord ground!
            reason: 'Test',
            effectiveDate: new Date('2026-12-05'),
            idempotencyKey: 'idemp-3',
            confirmSignature: true,
          },
          tenantId, // tenant calling!
          false
        )
      ).rejects.toThrow(BadRequestException)
    })

    it('rejects a landlord unilateral notice without a legal ground', async () => {
      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 40)

      await expect(
        service.create(
          contractId,
          {
            mode: 'unilateral',
            groundCode: 'NO_STATED_GROUND',
            reason: 'Muon lay lai nha',
            effectiveDate: futureDate,
            idempotencyKey: 'idemp-landlord-no-ground',
            confirmSignature: true,
          },
          landlordId,
          false
        )
      ).rejects.toThrow('TERMINATION_GROUND_NOT_ALLOWED_FOR_ROLE')
      expect(mockRequestRepo.save).not.toHaveBeenCalled()
    })

    it('still lets a tenant send a notice without a stated ground', async () => {
      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 40)

      const result = await service.create(
        contractId,
        {
          mode: 'unilateral',
          groundCode: 'NO_STATED_GROUND',
          reason: 'Chuyen cong tac',
          effectiveDate: futureDate,
          idempotencyKey: 'idemp-tenant-no-ground',
          confirmSignature: true,
        },
        tenantId,
        false
      )

      expect(result.status).toBe('delivered')
    })

    it('throws 400 when notice period is too short', async () => {
      const tomorrow = new Date()
      tomorrow.setDate(tomorrow.getDate() + 2)

      await expect(
        service.create(
          contractId,
          {
            mode: 'unilateral',
            groundCode: 'LNO_172_3_A',
            reason: 'Test',
            effectiveDate: tomorrow,
            idempotencyKey: 'idemp-4',
            confirmSignature: true,
          },
          tenantId,
          false
        )
      ).rejects.toThrow(BadRequestException)
    })

    it('creates an agreement request successfully', async () => {
      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 10)

      const result = await service.create(
        contractId,
        {
          mode: 'agreement',
          groundCode: 'MUTUAL',
          reason: 'Hai ben dong y cham dut',
          effectiveDate: futureDate,
          idempotencyKey: 'idemp-5',
          confirmSignature: true,
        },
        tenantId,
        false
      )

      expect(result.status).toBe('pending-counterparty')
      expect(result.mode).toBe('agreement')
      expect(result.documentHash).toHaveLength(64)
      expect(activeContract.terminationRequestId).toBe(result._id.toHexString())
      expect(mockLedgerOutbox.enqueue).toHaveBeenCalled()
      expect(mockNotifications.createNotification).toHaveBeenCalledWith(
        landlordId,
        expect.any(String),
        expect.any(String),
        'CONTRACT_TERMINATION',
        expect.any(Object)
      )
    })

    it('creates a unilateral notice successfully', async () => {
      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 35)

      const result = await service.create(
        contractId,
        {
          mode: 'unilateral',
          groundCode: 'LNO_172_3_A',
          reason: 'Nha hu hong nang khong sua',
          effectiveDate: futureDate,
          idempotencyKey: 'idemp-6',
          confirmSignature: true,
        },
        tenantId,
        false
      )

      expect(result.status).toBe('delivered')
      expect(result.mode).toBe('unilateral')
      expect(result.deliveredAt).toBeDefined()
      expect(result.noticeDaysApplied).toBe(30)
      expect(activeContract.terminationRequestId).toBe(result._id.toHexString())
      // Thông báo đơn phương có hiệu lực vào ngày đã chọn: ghi ngày ngay lúc gửi
      expect(activeContract.terminationEffectiveAt).toEqual(
        result.effectiveDate
      )
    })

    it('keeps terminationEffectiveAt null while an agreement is still pending', async () => {
      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 10)

      const result = await service.create(
        contractId,
        {
          mode: 'agreement',
          groundCode: 'MUTUAL',
          reason: 'Hai ben dong y cham dut',
          effectiveDate: futureDate,
          idempotencyKey: 'idemp-pending-date',
          confirmSignature: true,
        },
        tenantId,
        false
      )

      expect(activeContract.terminationRequestId).toBe(result._id.toHexString())
      expect(activeContract.terminationEffectiveAt).toBeNull()
    })
  })

  describe('accept', () => {
    const requestId = new ObjectId().toHexString()
    let agreementReq: ContractTerminationRequest

    beforeEach(() => {
      agreementReq = {
        _id: new ObjectId(requestId),
        contractId,
        mode: 'agreement',
        initiatorRole: 'tenant',
        initiatorId: tenantId,
        counterpartyId: landlordId,
        groundCode: 'MUTUAL',
        reason: 'Thoa thuan',
        effectiveDate: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
        status: 'pending-counterparty',
        deliveredAt: new Date(),
        documentHash: 'a'.repeat(64),
        idempotencyKey: 'key-1',
        createdAt: new Date(),
      } as unknown as ContractTerminationRequest

      mockRequestRepo.findOne.mockResolvedValue(agreementReq)
    })

    it('rejects when initiator tries to accept their own request', async () => {
      await expect(
        service.accept(
          contractId,
          requestId,
          { signatureHash: 'a'.repeat(64) },
          tenantId // initiator!
        )
      ).rejects.toThrow(ForbiddenException)
    })

    it('rejects when signatureHash does not match documentHash', async () => {
      await expect(
        service.accept(
          contractId,
          requestId,
          { signatureHash: 'wrong-hash' },
          landlordId // counterparty
        )
      ).rejects.toThrow(BadRequestException)
    })

    it('accepts agreement request successfully by counterparty', async () => {
      const result = await service.accept(
        contractId,
        requestId,
        { signatureHash: 'a'.repeat(64) },
        landlordId
      )

      expect(result.status).toBe('accepted')
      expect(result.response?.kind).toBe('accepted')
      expect(result.response?.signatureHash).toBe('a'.repeat(64))
      expect(mockLedgerOutbox.enqueue).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: 'contract.termination-agreed',
        })
      )
    })

    it.each([null, undefined, 'not-requested'])(
      'skips the ledger event for a contract never sent to the ledger (ledgerStatus=%s)',
      async ledgerStatus => {
        ;(activeContract as any).ledgerStatus = ledgerStatus

        await service.accept(
          contractId,
          requestId,
          { signatureHash: 'a'.repeat(64) },
          landlordId
        )

        expect(mockLedgerOutbox.enqueue).not.toHaveBeenCalledWith(
          expect.objectContaining({ eventType: 'contract.termination-agreed' })
        )
      }
    )

    it.each([
      ['pending', [`contract:${contractId}:contract.activated`]],
      ['failed', [`contract:${contractId}:contract.activated`]],
      ['confirmed', []],
    ])(
      'enqueues the termination step with the activation dependency unless the contract is confirmed (ledgerStatus=%s)',
      async (ledgerStatus, expectedKeys) => {
        ;(activeContract as any).ledgerStatus = ledgerStatus

        await service.accept(
          contractId,
          requestId,
          { signatureHash: 'a'.repeat(64) },
          landlordId
        )

        expect(mockLedgerOutbox.enqueue).toHaveBeenCalledWith(
          expect.objectContaining({
            eventType: 'contract.termination-agreed',
            dependencyKeys: expectedKeys,
          })
        )
      }
    )

    describe('effective immediately when the agreed date is today', () => {
      const dueTodayRequest = (): void => {
        agreementReq.effectiveDate = new Date()
        activeContract.terminationRequestId = requestId
      }

      it('terminates the contract at once, waives later rent and marks the request effective', async () => {
        dueTodayRequest()
        const later = new Date(Date.now() + 40 * 24 * 60 * 60 * 1000)
        const dueLater = { status: 'unpaid', dueDate: later }
        const dueBefore = {
          status: 'unpaid',
          dueDate: new Date(Date.now() - 1),
        }
        mockPaymentRepo.find.mockResolvedValue([dueLater, dueBefore])

        const res = await service.accept(
          contractId,
          requestId,
          { signatureHash: 'a'.repeat(64) },
          landlordId
        )

        expect(mockContractsService.applyTermination).toHaveBeenCalledWith(
          activeContract,
          expect.objectContaining({
            actorId: tenantId,
            reasonCode: 'MUTUAL',
            terminationRequestId: requestId,
            effectiveAt: agreementReq.effectiveDate,
          })
        )
        expect(dueLater.status).toBe('waived')
        expect(dueBefore.status).toBe('unpaid')
        expect(res.status).toBe('effective')
        expect(mockNotifications.createNotification).toHaveBeenCalledWith(
          tenantId,
          'Hợp đồng đã chấm dứt hiệu lực',
          expect.any(String),
          'CONTRACT_TERMINATION_EFFECTIVE',
          expect.objectContaining({ contractId, requestId })
        )
        expect(mockNotifications.createNotification).toHaveBeenCalledWith(
          landlordId,
          'Hợp đồng đã chấm dứt hiệu lực',
          expect.any(String),
          'CONTRACT_TERMINATION_EFFECTIVE',
          expect.objectContaining({ contractId, requestId })
        )
      })

      it('keeps the request accepted for the daily job when terminating fails', async () => {
        dueTodayRequest()
        mockContractsService.applyTermination.mockRejectedValue(
          new Error('db down')
        )

        const res = await service.accept(
          contractId,
          requestId,
          { signatureHash: 'a'.repeat(64) },
          landlordId
        )

        expect(res.status).toBe('accepted')
        expect(mockPaymentRepo.find).not.toHaveBeenCalled()
      })

      it('leaves a future-dated agreement to the daily job', async () => {
        const res = await service.accept(
          contractId,
          requestId,
          { signatureHash: 'a'.repeat(64) },
          landlordId
        )

        expect(res.status).toBe('accepted')
        expect(mockContractsService.applyTermination).not.toHaveBeenCalled()
      })
    })

    it('records the agreed effective date on the contract once accepted', async () => {
      activeContract.terminationRequestId = requestId

      await service.accept(
        contractId,
        requestId,
        { signatureHash: 'a'.repeat(64) },
        landlordId
      )

      expect(activeContract.terminationEffectiveAt).toEqual(
        agreementReq.effectiveDate
      )
      expect(mockContractRepo.save).toHaveBeenCalledWith(activeContract)
    })
  })

  describe('reject and cancel', () => {
    const requestId = new ObjectId().toHexString()
    let agreementReq: ContractTerminationRequest

    beforeEach(() => {
      agreementReq = {
        _id: new ObjectId(requestId),
        contractId,
        mode: 'agreement',
        initiatorRole: 'tenant',
        initiatorId: tenantId,
        counterpartyId: landlordId,
        status: 'pending-counterparty',
        effectiveDate: new Date('2026-12-01'),
      } as unknown as ContractTerminationRequest
      mockRequestRepo.findOne.mockResolvedValue(agreementReq)
    })

    it('allows counterparty to reject agreement and clears contract terminationRequestId', async () => {
      activeContract.terminationRequestId = requestId

      const res = await service.reject(
        contractId,
        requestId,
        { note: 'Khong dong y' },
        landlordId
      )

      expect(res.status).toBe('rejected')
      expect(res.response?.kind).toBe('rejected')
      expect(res.response?.note).toBe('Khong dong y')
      expect(activeContract.terminationRequestId).toBeNull()
    })

    it('allows initiator to cancel pending agreement', async () => {
      activeContract.terminationRequestId = requestId

      const res = await service.cancel(contractId, requestId, tenantId)
      expect(res.status).toBe('cancelled')
      expect(activeContract.terminationRequestId).toBeNull()
      expect(mockNotifications.createNotification).toHaveBeenCalledWith(
        landlordId,
        'Đề nghị thỏa thuận chấm dứt đã được rút lại',
        expect.any(String),
        'CONTRACT_TERMINATION',
        expect.objectContaining({ contractId })
      )
    })

    it('forbids stranger or counterparty from cancelling', async () => {
      await expect(
        service.cancel(contractId, requestId, landlordId)
      ).rejects.toThrow(ForbiddenException)
    })

    describe('withdrawing a unilateral notice', () => {
      let notice: ContractTerminationRequest

      beforeEach(() => {
        notice = {
          ...agreementReq,
          mode: 'unilateral',
          groundCode: 'LNO_172_3_A',
          status: 'delivered',
          response: null,
        } as unknown as ContractTerminationRequest
        mockRequestRepo.findOne.mockResolvedValue(notice)
        activeContract.terminationRequestId = requestId
        activeContract.terminationEffectiveAt = notice.effectiveDate
      })

      it('lets the sender withdraw a notice nobody has responded to', async () => {
        const res = await service.cancel(contractId, requestId, tenantId)

        expect(res.status).toBe('cancelled')
        expect(activeContract.terminationRequestId).toBeNull()
        expect(activeContract.terminationEffectiveAt).toBeNull()
        expect(mockNotifications.createNotification).toHaveBeenCalledWith(
          landlordId,
          'Thông báo đơn phương chấm dứt đã được thu hồi',
          expect.any(String),
          'CONTRACT_TERMINATION',
          expect.objectContaining({ contractId })
        )
      })

      it('forbids the receiving party and strangers from withdrawing', async () => {
        await expect(
          service.cancel(contractId, requestId, landlordId)
        ).rejects.toThrow(ForbiddenException)
        await expect(
          service.cancel(contractId, requestId, strangerId)
        ).rejects.toThrow(ForbiddenException)
        expect(notice.status).toBe('delivered')
      })

      it.each([['acknowledged'], ['objection']])(
        'refuses to withdraw once the receiver has responded (%s)',
        async kind => {
          notice.response = {
            kind,
            at: new Date(),
          } as unknown as NonNullable<ContractTerminationRequest['response']>

          await expect(
            service.cancel(contractId, requestId, tenantId)
          ).rejects.toThrow(
            new ConflictException('TERMINATION_REQUEST_NOT_PENDING')
          )
          expect(notice.status).toBe('delivered')
          expect(activeContract.terminationRequestId).toBe(requestId)
        }
      )

      it('refuses to withdraw an agreement that is already accepted', async () => {
        agreementReq.status = 'accepted'
        mockRequestRepo.findOne.mockResolvedValue(agreementReq)

        await expect(
          service.cancel(contractId, requestId, tenantId)
        ).rejects.toThrow(
          new ConflictException('TERMINATION_REQUEST_NOT_PENDING')
        )
      })

      it('refuses to withdraw a notice that is no longer delivered', async () => {
        notice.status = 'effective'

        await expect(
          service.cancel(contractId, requestId, tenantId)
        ).rejects.toThrow(ConflictException)
      })
    })
  })

  describe('acknowledge and object', () => {
    const requestId = new ObjectId().toHexString()
    let unilateralReq: ContractTerminationRequest

    beforeEach(() => {
      unilateralReq = {
        _id: new ObjectId(requestId),
        contractId,
        mode: 'unilateral',
        initiatorRole: 'tenant',
        initiatorId: tenantId,
        counterpartyId: landlordId,
        status: 'delivered',
        effectiveDate: new Date('2026-12-15'),
      } as unknown as ContractTerminationRequest
      mockRequestRepo.findOne.mockResolvedValue(unilateralReq)
    })

    it('allows counterparty to acknowledge unilateral notice', async () => {
      const res = await service.acknowledge(contractId, requestId, landlordId)
      expect(res.response?.kind).toBe('acknowledged')
    })

    it('allows counterparty to object unilateral notice with note', async () => {
      const res = await service.object(
        contractId,
        requestId,
        { note: 'Phan doi ly do' },
        landlordId
      )
      expect(res.response?.kind).toBe('objection')
      expect(res.response?.note).toBe('Phan doi ly do')
      expect(mockLedgerOutbox.enqueue).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: 'contract.termination-objection',
        })
      )
      expect(mockNotifications.createNotification).toHaveBeenCalledWith(
        tenantId,
        'Bên kia phản đối thông báo chấm dứt',
        expect.stringContaining('Phan doi ly do'),
        'CONTRACT_TERMINATION',
        expect.objectContaining({ contractId })
      )
    })

    it('notifies initiator when counterparty acknowledges', async () => {
      await service.acknowledge(contractId, requestId, landlordId)
      expect(mockNotifications.createNotification).toHaveBeenCalledWith(
        tenantId,
        'Bên kia đã xác nhận nhận thông báo chấm dứt',
        expect.any(String),
        'CONTRACT_TERMINATION',
        expect.objectContaining({ contractId })
      )
    })

    it('rejects a second response so the first one is never overwritten', async () => {
      await service.acknowledge(contractId, requestId, landlordId)

      await expect(
        service.object(contractId, requestId, { note: 'Phan doi' }, landlordId)
      ).rejects.toThrow(ConflictException)
      await expect(
        service.acknowledge(contractId, requestId, landlordId)
      ).rejects.toThrow(ConflictException)
      expect(unilateralReq.response?.kind).toBe('acknowledged')
    })

    it('forbids initiator from acknowledging or objecting their own notice', async () => {
      await expect(
        service.acknowledge(contractId, requestId, tenantId)
      ).rejects.toThrow(ForbiddenException)

      await expect(
        service.object(contractId, requestId, { note: 'Phan doi' }, tenantId)
      ).rejects.toThrow(ForbiddenException)
    })
  })

  describe('getPdf', () => {
    const requestId = new ObjectId().toHexString()
    it('returns pdf buffer for participant', async () => {
      mockRequestRepo.findOne.mockResolvedValue({
        _id: new ObjectId(requestId),
        contractId,
        mode: 'unilateral',
        initiatorRole: 'tenant',
        groundCode: 'LNO_172_3_A',
        reason: 'Reason',
        effectiveDate: new Date('2026-12-15'),
        status: 'delivered',
        deliveredAt: new Date(),
        createdAt: new Date(),
      })

      const pdf = await service.getPdf(contractId, requestId, tenantId, false)
      expect(pdf.buffer).toBeInstanceOf(Buffer)
      expect(pdf.filename).toContain('thong-bao-cham-dut')
    })
  })

  describe('initiator signature at creation', () => {
    const futureDate = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000)
    const input = {
      mode: 'unilateral' as const,
      groundCode: 'LNO_172_3_A' as const,
      reason: 'Hu hong nang',
      effectiveDate: futureDate,
      idempotencyKey: 'sig-key-1',
      confirmSignature: true,
    }

    it.each([
      ['missing', undefined],
      ['null', null],
    ])('rejects create when confirmSignature is %s', async (_label, value) => {
      await expect(
        service.create(
          contractId,
          { ...input, confirmSignature: value },
          tenantId,
          false
        )
      ).rejects.toThrow('TERMINATION_SIGNATURE_REQUIRED')
    })

    it('rejects create when confirmSignature is not true', async () => {
      await expect(
        service.create(
          contractId,
          { ...input, confirmSignature: false },
          tenantId,
          false
        )
      ).rejects.toThrow(
        new BadRequestException('TERMINATION_SIGNATURE_REQUIRED')
      )
      expect(mockRequestRepo.save).not.toHaveBeenCalled()
    })

    it('records initiatorSignature bound to the document hash', async () => {
      const result = await service.create(contractId, input, tenantId, false)

      expect(result.initiatorSignature).toMatchObject({
        signerId: tenantId,
        role: 'tenant',
        documentHash: result.documentHash,
      })
      expect(result.initiatorSignature?.signedAt).toBeInstanceOf(Date)
      expect(result.agreementDocumentHash).toBeNull()
    })

    it('returns 403 (not 409) for a stranger on a non-active contract', async () => {
      activeContract.status = 'terminated'
      await expect(
        service.create(contractId, input, strangerId, false)
      ).rejects.toThrow(ForbiddenException)
    })
  })

  describe('counterparty-only responses', () => {
    const staffId = 'staff-1'
    const requestId = new ObjectId().toHexString()
    const futureDate = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000)
    let pendingAgreement: ContractTerminationRequest
    let deliveredNotice: ContractTerminationRequest

    beforeEach(() => {
      pendingAgreement = {
        _id: new ObjectId(requestId),
        contractId,
        mode: 'agreement',
        initiatorRole: 'tenant',
        initiatorId: tenantId,
        counterpartyId: landlordId,
        groundCode: 'MUTUAL',
        reason: 'Thoa thuan',
        effectiveDate: futureDate,
        status: 'pending-counterparty',
        deliveredAt: new Date(),
        documentHash: 'a'.repeat(64),
        idempotencyKey: 'key-1',
        createdAt: new Date(),
      } as unknown as ContractTerminationRequest
      deliveredNotice = {
        ...pendingAgreement,
        mode: 'unilateral',
        groundCode: 'LNO_172_3_A',
        status: 'delivered',
      } as unknown as ContractTerminationRequest
    })

    it.each([
      [
        'accept',
        () =>
          service.accept(
            contractId,
            requestId,
            { signatureHash: 'a'.repeat(64) },
            staffId
          ),
      ],
      [
        'reject',
        () => service.reject(contractId, requestId, { note: 'x' }, staffId),
      ],
      ['cancel', () => service.cancel(contractId, requestId, staffId)],
    ])('staff cannot %s an agreement request', async (_name, call) => {
      mockRequestRepo.findOne.mockResolvedValue(pendingAgreement)
      await expect(call()).rejects.toThrow(
        new ForbiddenException('CONTRACT_TERMINATION_ACCESS_DENIED')
      )
      expect(mockRequestRepo.save).not.toHaveBeenCalled()
    })

    it.each([
      [
        'acknowledge',
        () => service.acknowledge(contractId, requestId, staffId),
      ],
      [
        'object',
        () => service.object(contractId, requestId, { note: 'x' }, staffId),
      ],
    ])('staff cannot %s a unilateral notice', async (_name, call) => {
      mockRequestRepo.findOne.mockResolvedValue(deliveredNotice)
      await expect(call()).rejects.toThrow(
        new ForbiddenException('CONTRACT_TERMINATION_ACCESS_DENIED')
      )
      expect(mockRequestRepo.save).not.toHaveBeenCalled()
    })

    it('checks authorization before status (stranger gets 403 on a non-pending request)', async () => {
      pendingAgreement.status = 'rejected'
      mockRequestRepo.findOne.mockResolvedValue(pendingAgreement)
      await expect(
        service.accept(
          contractId,
          requestId,
          { signatureHash: 'a'.repeat(64) },
          strangerId
        )
      ).rejects.toThrow(ForbiddenException)
    })

    describe('accept side effects', () => {
      const goodInput = { signatureHash: 'a'.repeat(64) }

      it('keeps the original documentHash and stores agreementDocumentHash', async () => {
        mockRequestRepo.findOne.mockResolvedValue(pendingAgreement)
        const result = await service.accept(
          contractId,
          requestId,
          goodInput,
          landlordId
        )

        expect(result.documentHash).toBe('a'.repeat(64))
        expect(result.agreementDocumentHash).toMatch(/^[0-9a-f]{64}$/)
        expect(mockLedgerOutbox.enqueue).toHaveBeenCalledWith(
          expect.objectContaining({
            aggregateType: 'contract-termination',
            aggregateId: requestId,
            eventType: 'contract.termination-agreed',
            action: 'recordContractEvent',
            args: [
              contractId,
              `${requestId}.contract.termination-agreed`,
              result.agreementDocumentHash,
            ],
          })
        )
      })

      it('notifies both initiator and counterparty', async () => {
        mockRequestRepo.findOne.mockResolvedValue(pendingAgreement)
        await service.accept(contractId, requestId, goodInput, landlordId)

        const recipients = mockNotifications.createNotification.mock.calls.map(
          (c: unknown[]) => c[0]
        )
        expect(recipients).toEqual(
          expect.arrayContaining([tenantId, landlordId])
        )
      })

      it('throws 409 when the contract is no longer active', async () => {
        activeContract.status = 'terminated'
        mockRequestRepo.findOne.mockResolvedValue(pendingAgreement)
        await expect(
          service.accept(contractId, requestId, goodInput, landlordId)
        ).rejects.toThrow(
          new ConflictException('CONTRACT_TERMINATION_REQUIRES_ACTIVE')
        )
      })

      it('throws 400 when the effective date has already passed', async () => {
        pendingAgreement.effectiveDate = new Date('2020-01-01')
        mockRequestRepo.findOne.mockResolvedValue(pendingAgreement)
        await expect(
          service.accept(contractId, requestId, goodInput, landlordId)
        ).rejects.toThrow(
          new BadRequestException('TERMINATION_EFFECTIVE_DATE_INVALID')
        )
      })
    })
  })
})
