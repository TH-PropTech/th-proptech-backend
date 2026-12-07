/* eslint-disable @typescript-eslint/explicit-function-return-type -- fixture factories trong test */
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common'
import { ObjectId } from 'mongodb'
import { Contract } from '../schemas/contract.schema'
import { ContractMaintenanceService } from './contract-maintenance.service'

const CONTRACT_ID = new ObjectId().toHexString()
const TENANT = 'tenant-1'
const LANDLORD = 'landlord-1'

function setup(row: Record<string, unknown> | null, matchedCount = 1) {
  const contracts = {
    aggregate: jest.fn(() => ({
      toArray: () => Promise.resolve(row ? [row] : []),
    })),
    updateOne: jest.fn(() => Promise.resolve({ matchedCount })),
  }
  const notifications = { createNotification: jest.fn(() => Promise.resolve()) }
  const service = new ContractMaintenanceService(
    contracts as never,
    notifications as never
  )
  return { service, contracts, notifications }
}

const activeContract = (extra: Record<string, unknown> = {}) => ({
  _id: new ObjectId(CONTRACT_ID),
  tenantId: TENANT,
  landlordId: LANDLORD,
  status: 'active',
  ...extra,
})

const tenant = { userId: TENANT, isStaff: false }
const landlord = { userId: LANDLORD, isStaff: false }

describe('ContractMaintenanceService', () => {
  it('khách thuê gửi yêu cầu: $push có trần, trả pending và báo chủ nhà', async () => {
    const { service, contracts, notifications } = setup(activeContract())

    const result = await service.create(
      CONTRACT_ID,
      { description: 'Vòi nước bồn rửa bị rỉ', images: ['https://x/a.jpg'] },
      tenant
    )

    expect(result.status).toBe('pending')
    const [normalizeFilter, normalizeUpdate] = contracts.updateOne.mock
      .calls[0] as unknown as [Record<string, unknown>, Record<string, unknown>]
    expect(normalizeFilter.maintenanceRequests).toBeNull()
    expect(normalizeUpdate).toEqual({ $set: { maintenanceRequests: [] } })
    const [filter, update] = contracts.updateOne.mock.calls[1] as unknown as [
      Record<string, unknown>,
      { $push: { maintenanceRequests: { description: string } } },
    ]
    expect(filter.status).toBe('active')
    expect(filter['maintenanceRequests.99']).toEqual({ $exists: false })
    expect(update.$push.maintenanceRequests.description).toBe(
      'Vòi nước bồn rửa bị rỉ'
    )
    expect(notifications.createNotification).toHaveBeenCalledWith(
      LANDLORD,
      expect.any(String),
      expect.any(String),
      'contract-maintenance',
      { contractId: CONTRACT_ID, link: `/contracts/${CONTRACT_ID}` }
    )
  })

  it('hợp đồng chưa active: 409, không ghi', async () => {
    const { service, contracts } = setup(
      activeContract({ status: 'awaiting-signature' })
    )
    await expect(
      service.create(CONTRACT_ID, { description: 'Hỏng bóng đèn' }, tenant)
    ).rejects.toBeInstanceOf(ConflictException)
    expect(contracts.updateOne).not.toHaveBeenCalled()
  })

  it('không phải khách thuê: 403', async () => {
    const { service } = setup(activeContract())
    await expect(
      service.create(CONTRACT_ID, { description: 'Hỏng bóng đèn' }, landlord)
    ).rejects.toBeInstanceOf(ForbiddenException)
  })

  it('vượt trần: 409', async () => {
    const { service } = setup(activeContract(), 0)
    await expect(
      service.create(CONTRACT_ID, { description: 'Hỏng bóng đèn' }, tenant)
    ).rejects.toBeInstanceOf(ConflictException)
  })

  it('lỗi thông báo không làm hỏng việc gửi', async () => {
    const { service, notifications } = setup(activeContract())
    notifications.createNotification.mockRejectedValueOnce(new Error('down'))
    await expect(
      service.create(CONTRACT_ID, { description: 'Hỏng bóng đèn' }, tenant)
    ).resolves.toMatchObject({ status: 'pending' })
  })

  describe('resolve', () => {
    const requestId = new ObjectId()
    const withRequest = () =>
      activeContract({
        maintenanceRequests: [
          {
            _id: requestId,
            description: 'Hỏng bóng đèn',
            images: [],
            status: 'pending',
            resolutionNote: null,
            createdAt: new Date(),
            resolvedAt: null,
          },
        ],
      })

    it('chủ nhà đánh dấu đã xử lý và báo khách thuê', async () => {
      const { service, contracts, notifications } = setup(withRequest())
      const result = await service.resolve(
        CONTRACT_ID,
        requestId.toHexString(),
        { note: 'Đã thay bóng' },
        landlord
      )
      expect(result.status).toBe('resolved')
      expect(result.resolvedAt).not.toBeNull()
      const [filter] = contracts.updateOne.mock.calls[0] as unknown as [
        { maintenanceRequests: { $elemMatch: { status: string } } },
      ]
      expect(filter.maintenanceRequests.$elemMatch.status).toBe('pending')
      expect(notifications.createNotification).toHaveBeenCalledWith(
        TENANT,
        expect.any(String),
        expect.any(String),
        'contract-maintenance',
        expect.any(Object)
      )
    })

    it('khách thuê tự đánh dấu: 403', async () => {
      const { service } = setup(withRequest())
      await expect(
        service.resolve(CONTRACT_ID, requestId.toHexString(), {}, tenant)
      ).rejects.toBeInstanceOf(ForbiddenException)
    })

    it('đã xử lý rồi: 409', async () => {
      const { service } = setup(withRequest(), 0)
      await expect(
        service.resolve(CONTRACT_ID, requestId.toHexString(), {}, landlord)
      ).rejects.toBeInstanceOf(ConflictException)
    })

    it('mã yêu cầu không tồn tại: 404', async () => {
      const { service } = setup(withRequest())
      await expect(
        service.resolve(CONTRACT_ID, new ObjectId().toHexString(), {}, landlord)
      ).rejects.toBeInstanceOf(NotFoundException)
    })
  })

  it('list: mới nhất trước, người ngoài 403, staff xem được', async () => {
    const older = {
      _id: new ObjectId(),
      description: 'cũ',
      images: [],
      status: 'resolved',
      resolutionNote: null,
      createdAt: new Date('2026-01-01'),
      resolvedAt: new Date('2026-01-02'),
    }
    const newer = {
      ...older,
      _id: new ObjectId(),
      description: 'mới',
      status: 'pending',
      createdAt: new Date('2026-02-01'),
      resolvedAt: null,
    }
    const { service } = setup(
      activeContract({ maintenanceRequests: [older, newer] })
    )

    const items = await service.list(CONTRACT_ID, landlord)
    expect(items.map(item => item.description)).toEqual(['mới', 'cũ'])
    await expect(
      service.list(CONTRACT_ID, { userId: 'other', isStaff: false })
    ).rejects.toBeInstanceOf(ForbiddenException)
    await expect(
      service.list(CONTRACT_ID, { userId: 'staff', isStaff: true })
    ).resolves.toHaveLength(2)
  })
})

describe('Contract.maintenanceRequests', () => {
  it('bị bỏ khỏi entity vừa nạp để save() không đè mảng', () => {
    const contract = new Contract()
    contract.maintenanceRequests = [{ description: 'stale' } as never]
    contract.stripMaintenanceRequests?.()
    expect('maintenanceRequests' in contract).toBe(false)
  })
})
