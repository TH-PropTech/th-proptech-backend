import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common'
import { ObjectId } from 'mongodb'
import type { MongoRepository } from 'typeorm'
import type { Mock } from 'vitest'
import type { NotificationsService } from '../../notifications/services/notifications.service'
import type { Apartment } from '../schemas/apartment.schema'
import type { ListingEditRequest } from '../schemas/listing-edit-request.schema'
import { ListingEditRequestsService } from './listing-edit-requests.service'

const APARTMENT_ID = '507f1f77bcf86cd799439011'
const REQUEST_ID = '507f1f77bcf86cd799439022'

interface Setup {
  service: ListingEditRequestsService
  requests: Record<
    'findOne' | 'find' | 'findAndCount' | 'create' | 'save' | 'updateOne',
    Mock
  >
  apartments: { findOne: Mock }
  notifications: { createNotification: Mock }
}

function setup(): Setup {
  const requests = {
    findOne: vi.fn(),
    find: vi.fn(),
    findAndCount: vi.fn(),
    create: vi.fn((value: object) => ({ _id: new ObjectId(), ...value })),
    save: vi.fn((value: unknown) => Promise.resolve(value)),
    updateOne: vi.fn(),
  }
  const apartments = { findOne: vi.fn() }
  const notifications = { createNotification: vi.fn().mockResolvedValue(null) }
  const service = new ListingEditRequestsService(
    requests as unknown as MongoRepository<ListingEditRequest>,
    apartments as unknown as MongoRepository<Apartment>,
    notifications as unknown as NotificationsService
  )
  return { service, requests, apartments, notifications }
}

const availableApartment = {
  _id: new ObjectId(APARTMENT_ID),
  landlordId: 'landlord-1',
  status: 'available',
  title: 'Căn hộ Q1',
}

describe('ListingEditRequestsService', () => {
  describe('create', () => {
    it('stores an open request for the owning landlord of an available listing', async () => {
      const { service, requests, apartments } = setup()
      apartments.findOne.mockResolvedValue(availableApartment)
      requests.findOne.mockResolvedValue(null)

      const result = await service.create('landlord-1', {
        apartmentId: APARTMENT_ID,
        note: '  Đổi giá thuê  ',
      })

      expect(result).toEqual(
        expect.objectContaining({
          apartmentId: APARTMENT_ID,
          apartmentTitle: 'Căn hộ Q1',
          landlordId: 'landlord-1',
          note: 'Đổi giá thuê',
          status: 'open',
        })
      )
    })

    it('rejects another landlord', async () => {
      const { service, apartments } = setup()
      apartments.findOne.mockResolvedValue(availableApartment)
      await expect(
        service.create('landlord-2', { apartmentId: APARTMENT_ID, note: 'x' })
      ).rejects.toBeInstanceOf(ForbiddenException)
    })

    it('rejects a listing that is not available, since the landlord edits it directly', async () => {
      const { service, apartments } = setup()
      apartments.findOne.mockResolvedValue({
        ...availableApartment,
        status: 'pending',
      })
      await expect(
        service.create('landlord-1', { apartmentId: APARTMENT_ID, note: 'x' })
      ).rejects.toBeInstanceOf(BadRequestException)
    })

    it('rejects an unknown or malformed apartment id', async () => {
      const { service, apartments } = setup()
      await expect(
        service.create('landlord-1', { apartmentId: 'nope', note: 'x' })
      ).rejects.toBeInstanceOf(NotFoundException)
      apartments.findOne.mockResolvedValue(null)
      await expect(
        service.create('landlord-1', { apartmentId: APARTMENT_ID, note: 'x' })
      ).rejects.toBeInstanceOf(NotFoundException)
    })

    it('refuses a second open request for the same listing', async () => {
      const { service, requests, apartments } = setup()
      apartments.findOne.mockResolvedValue(availableApartment)
      requests.findOne.mockResolvedValue({ status: 'open' })
      await expect(
        service.create('landlord-1', { apartmentId: APARTMENT_ID, note: 'x' })
      ).rejects.toBeInstanceOf(ConflictException)
    })
  })

  describe('queue', () => {
    it('defaults to open requests, oldest first', async () => {
      const { service, requests } = setup()
      requests.findAndCount.mockResolvedValue([[{ note: 'a' }], 1])

      const result = await service.queue({})

      expect(requests.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: 'open' },
          order: { createdAt: 'ASC' },
          skip: 0,
          take: 20,
        })
      )
      expect(result).toEqual({
        items: [{ note: 'a' }],
        total: 1,
        page: 1,
        limit: 20,
      })
    })
  })

  describe('resolve', () => {
    it('closes an open request and notifies the landlord', async () => {
      const { service, requests, notifications } = setup()
      requests.updateOne.mockResolvedValue({ matchedCount: 1 })
      requests.findOne.mockResolvedValue({
        _id: new ObjectId(REQUEST_ID),
        apartmentId: APARTMENT_ID,
        apartmentTitle: 'Căn hộ Q1',
        landlordId: 'landlord-1',
        status: 'done',
        staffNote: null,
      })

      const result = await service.resolve(REQUEST_ID, 'staff-1', {
        resolution: 'done',
      })

      const [filter, update] = requests.updateOne.mock.calls[0] as [
        unknown,
        { $set: Record<string, unknown> },
      ]
      expect(filter).toEqual({ _id: new ObjectId(REQUEST_ID), status: 'open' })
      expect(update.$set).toMatchObject({
        status: 'done',
        resolvedBy: 'staff-1',
      })
      expect(result.status).toBe('done')
      expect(notifications.createNotification).toHaveBeenCalledWith(
        'landlord-1',
        expect.any(String),
        expect.any(String),
        'listing-edit-request-resolved',
        expect.any(Object)
      )
    })

    it('refuses to resolve a request that is already closed', async () => {
      const { service, requests, notifications } = setup()
      requests.updateOne.mockResolvedValue({ matchedCount: 0 })
      requests.findOne.mockResolvedValue({ status: 'done' })
      await expect(
        service.resolve(REQUEST_ID, 'staff-2', { resolution: 'declined' })
      ).rejects.toBeInstanceOf(ConflictException)
      expect(notifications.createNotification).not.toHaveBeenCalled()
    })

    it('returns not found for a missing request and survives a notification failure', async () => {
      const { service, requests, notifications } = setup()
      requests.updateOne.mockResolvedValue({ matchedCount: 0 })
      requests.findOne.mockResolvedValue(null)
      await expect(
        service.resolve(REQUEST_ID, 'staff-1', { resolution: 'done' })
      ).rejects.toBeInstanceOf(NotFoundException)
      await expect(
        service.resolve('bad-id', 'staff-1', { resolution: 'done' })
      ).rejects.toBeInstanceOf(NotFoundException)

      requests.updateOne.mockResolvedValue({ matchedCount: 1 })
      requests.findOne.mockResolvedValue({
        _id: new ObjectId(REQUEST_ID),
        landlordId: 'landlord-1',
        apartmentTitle: 'A',
        apartmentId: APARTMENT_ID,
        status: 'declined',
        staffNote: 'Không phù hợp',
      })
      notifications.createNotification.mockRejectedValue(new Error('down'))
      const result = await service.resolve(REQUEST_ID, 'staff-1', {
        resolution: 'declined',
        staffNote: 'Không phù hợp',
      })
      expect(result.status).toBe('declined')
    })
  })
})
