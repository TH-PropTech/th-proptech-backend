import { BadRequestException } from '@nestjs/common'
import { ROLES_KEY } from '../../../common/decorators/roles.decorator'
import { PaymentsController } from './payments.controller'
import type { PaymentsService } from '../services/payments.service'

describe('PaymentsController', () => {
  const service = {
    getByContract: jest.fn(),
    getByContracts: jest.fn(),
    confirmPayment: jest.fn(),
    waivePenalty: jest.fn(),
  }
  const controller = new PaymentsController(
    service as unknown as PaymentsService
  )

  beforeEach(() => jest.clearAllMocks())

  it('passes the JWT identity and staff relationship to schedule reads', async () => {
    service.getByContract.mockResolvedValue([])
    await controller.getByContract('contract-1', undefined, {
      _id: 'staff-1',
      roles: ['staff'],
    })

    expect(service.getByContract).toHaveBeenCalledWith(
      'contract-1',
      'staff-1',
      true
    )
  })

  it('requires a contract id and authenticated identity', () => {
    expect(() => controller.getByContract('', undefined, {})).toThrow(
      BadRequestException
    )
  })

  describe('contractIds batch', () => {
    const tenant = { _id: 'tenant-1', roles: ['tenant'] }

    it('trims, dedupes and delegates to getByContracts', async () => {
      service.getByContracts.mockResolvedValue([])
      await controller.getByContract(undefined, ' a , b,a,, ', tenant)
      expect(service.getByContracts).toHaveBeenCalledWith(
        ['a', 'b'],
        'tenant-1',
        false
      )
      expect(service.getByContract).not.toHaveBeenCalled()
    })

    it('keeps the single contractId flow when both are given', async () => {
      service.getByContract.mockResolvedValue([])
      await controller.getByContract('c-1', 'a,b', tenant)
      expect(service.getByContract).toHaveBeenCalledWith(
        'c-1',
        'tenant-1',
        false
      )
      expect(service.getByContracts).not.toHaveBeenCalled()
    })

    it('rejects an empty list with CONTRACT_ID_REQUIRED', () => {
      expect(() => controller.getByContract(undefined, ' , ', tenant)).toThrow(
        'CONTRACT_ID_REQUIRED'
      )
    })

    it('rejects more than 50 unique ids with CONTRACT_IDS_TOO_MANY', () => {
      const ids = Array.from({ length: 51 }, (_, i) => `id-${i}`).join(',')
      expect(() => controller.getByContract(undefined, ids, tenant)).toThrow(
        'CONTRACT_IDS_TOO_MANY'
      )
    })
  })

  it('delegates manual confirmation to the service', async () => {
    service.confirmPayment.mockResolvedValue({ status: 'paid' })
    await controller.confirm('payment-1', 'staff-1')
    expect(service.confirmPayment).toHaveBeenCalledWith(
      'payment-1',
      'staff-1',
      true
    )
  })

  it('lets only landlords waive a penalty and passes the reason through', async () => {
    const handler = Object.getOwnPropertyDescriptor(
      PaymentsController.prototype,
      'waivePenalty'
    )?.value as object
    expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual(['landlord'])

    service.waivePenalty.mockResolvedValue({ status: 'waived' })
    await controller.waivePenalty(
      'penalty-1',
      { reason: 'Khách thuê gặp khó khăn' },
      'landlord-1'
    )
    expect(service.waivePenalty).toHaveBeenCalledWith(
      'penalty-1',
      'landlord-1',
      'Khách thuê gặp khó khăn'
    )
  })
})
