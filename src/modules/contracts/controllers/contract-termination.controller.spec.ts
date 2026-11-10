/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common'
import { ContractTerminationController } from './contract-termination.controller'
import type { ContractTerminationService } from '../services/contract-termination.service'
import type { UserPayload } from '../../auth/interfaces/auth.interface'

describe('ContractTerminationController', () => {
  let controller: ContractTerminationController
  let mockService: Record<keyof ContractTerminationService, any>

  const contractId = 'c-123'
  const requestId = 'r-456'
  const userTenant: UserPayload = {
    _id: 'tenant-1',
    roles: ['tenant'],
  }
  const userStaff: UserPayload = {
    _id: 'staff-1',
    roles: ['staff'],
  }

  beforeEach(() => {
    mockService = {
      getGrounds: vi
        .fn()
        .mockResolvedValue([
          { code: 'LNO_172_3_A', citation: 'C1', description: 'D1' },
        ]),
      getRequests: vi.fn().mockResolvedValue([{ _id: requestId, contractId }]),
      create: vi
        .fn()
        .mockResolvedValue({
          _id: requestId,
          contractId,
          status: 'pending-counterparty',
        }),
      accept: vi.fn().mockResolvedValue({ _id: requestId, status: 'accepted' }),
      reject: vi.fn().mockResolvedValue({ _id: requestId, status: 'rejected' }),
      cancel: vi
        .fn()
        .mockResolvedValue({ _id: requestId, status: 'cancelled' }),
      acknowledge: vi
        .fn()
        .mockResolvedValue({
          _id: requestId,
          response: { kind: 'acknowledged' },
        }),
      object: vi
        .fn()
        .mockResolvedValue({ _id: requestId, response: { kind: 'objection' } }),
      getPdf: vi
        .fn()
        .mockResolvedValue({
          buffer: Buffer.from('%PDF-1.4'),
          filename: 'test.pdf',
        }),
    } as any

    controller = new ContractTerminationController(
      mockService as unknown as ContractTerminationService
    )
  })

  describe('getGrounds', () => {
    it('calls service.getGrounds with user id and staff flag', async () => {
      const res = await controller.getGrounds(contractId, userTenant)
      expect(res).toEqual([
        { code: 'LNO_172_3_A', citation: 'C1', description: 'D1' },
      ])
      expect(mockService.getGrounds).toHaveBeenCalledWith(
        contractId,
        'tenant-1',
        false
      )
    })

    it('passes isStaff=true for staff user', async () => {
      await controller.getGrounds(contractId, userStaff)
      expect(mockService.getGrounds).toHaveBeenCalledWith(
        contractId,
        'staff-1',
        true
      )
    })

    it('propagates 403 ForbiddenException', async () => {
      mockService.getGrounds.mockRejectedValue(
        new ForbiddenException('CONTRACT_TERMINATION_ACCESS_DENIED')
      )
      await expect(
        controller.getGrounds(contractId, userTenant)
      ).rejects.toThrow(ForbiddenException)
    })

    it('propagates 404 NotFoundException', async () => {
      mockService.getGrounds.mockRejectedValue(
        new NotFoundException('CONTRACT_NOT_FOUND')
      )
      await expect(
        controller.getGrounds(contractId, userTenant)
      ).rejects.toThrow(NotFoundException)
    })
  })

  describe('getRequests', () => {
    it('calls service.getRequests', async () => {
      const res = await controller.getRequests(contractId, userTenant)
      expect(res).toHaveLength(1)
      expect(mockService.getRequests).toHaveBeenCalledWith(
        contractId,
        'tenant-1',
        false
      )
    })
  })

  describe('createRequest', () => {
    const dto = {
      mode: 'agreement' as const,
      groundCode: 'MUTUAL' as const,
      reason: 'Reason',
      effectiveDate: '2026-12-01T00:00:00.000Z',
      idempotencyKey: 'key-1',
      confirmSignature: true,
    }

    it('calls service.create', async () => {
      const res = await controller.createRequest(contractId, dto, userTenant)
      expect(res._id).toBe(requestId)
      expect(mockService.create).toHaveBeenCalledWith(
        contractId,
        dto,
        'tenant-1',
        false
      )
    })

    it('propagates 409 ConflictException when already open or not active', async () => {
      mockService.create.mockRejectedValue(
        new ConflictException('CONTRACT_TERMINATION_ALREADY_OPEN')
      )
      await expect(
        controller.createRequest(contractId, dto, userTenant)
      ).rejects.toThrow(ConflictException)
    })

    it('propagates 400 BadRequestException for notice too short', async () => {
      mockService.create.mockRejectedValue(
        new BadRequestException('TERMINATION_NOTICE_TOO_SHORT')
      )
      await expect(
        controller.createRequest(contractId, dto, userTenant)
      ).rejects.toThrow(BadRequestException)
    })
  })

  describe('acceptRequest', () => {
    it('calls service.accept', async () => {
      const res = await controller.acceptRequest(
        contractId,
        requestId,
        { signatureHash: 'hash-1' },
        userTenant
      )
      expect(res.status).toBe('accepted')
      expect(mockService.accept).toHaveBeenCalledWith(
        contractId,
        requestId,
        { signatureHash: 'hash-1' },
        'tenant-1'
      )
    })

    it('propagates 400 BadRequestException on digest mismatch', async () => {
      mockService.accept.mockRejectedValue(
        new BadRequestException('TERMINATION_SIGNATURE_DIGEST_MISMATCH')
      )
      await expect(
        controller.acceptRequest(
          contractId,
          requestId,
          { signatureHash: 'wrong' },
          userTenant
        )
      ).rejects.toThrow(BadRequestException)
    })
  })

  describe('rejectRequest', () => {
    it('calls service.reject', async () => {
      const res = await controller.rejectRequest(
        contractId,
        requestId,
        { note: 'No' },
        userTenant
      )
      expect(res.status).toBe('rejected')
      expect(mockService.reject).toHaveBeenCalledWith(
        contractId,
        requestId,
        { note: 'No' },
        'tenant-1'
      )
    })
  })

  describe('cancelRequest', () => {
    it('calls service.cancel', async () => {
      const res = await controller.cancelRequest(
        contractId,
        requestId,
        userTenant
      )
      expect(res.status).toBe('cancelled')
      expect(mockService.cancel).toHaveBeenCalledWith(
        contractId,
        requestId,
        'tenant-1'
      )
    })
  })

  describe('acknowledgeRequest', () => {
    it('calls service.acknowledge', async () => {
      const res = await controller.acknowledgeRequest(
        contractId,
        requestId,
        userTenant
      )
      expect(res.response?.kind).toBe('acknowledged')
      expect(mockService.acknowledge).toHaveBeenCalledWith(
        contractId,
        requestId,
        'tenant-1'
      )
    })
  })

  describe('objectRequest', () => {
    it('calls service.object', async () => {
      const res = await controller.objectRequest(
        contractId,
        requestId,
        { note: 'Objection reason' },
        userTenant
      )
      expect(res.response?.kind).toBe('objection')
      expect(mockService.object).toHaveBeenCalledWith(
        contractId,
        requestId,
        { note: 'Objection reason' },
        'tenant-1'
      )
    })

    it('propagates 400 BadRequestException when note is empty', async () => {
      mockService.object.mockRejectedValue(
        new BadRequestException('OBJECTION_NOTE_REQUIRED')
      )
      await expect(
        controller.objectRequest(
          contractId,
          requestId,
          { note: '' },
          userTenant
        )
      ).rejects.toThrow(BadRequestException)
    })
  })

  describe('getPdf', () => {
    it('sets pdf headers and sends buffer', async () => {
      const mockRes: any = {
        setHeader: vi.fn(),
        send: vi.fn(),
      }

      await controller.getPdf(contractId, requestId, userTenant, mockRes)
      expect(mockRes.setHeader).toHaveBeenCalledWith(
        'Content-Type',
        'application/pdf'
      )
      expect(mockRes.setHeader).toHaveBeenCalledWith(
        'Content-Disposition',
        expect.stringContaining('inline; filename=')
      )
      expect(mockRes.send).toHaveBeenCalledWith(expect.any(Buffer))
    })
  })
})
