/* eslint-disable @typescript-eslint/explicit-function-return-type -- fixture factories trong test */
import { ConflictException, ForbiddenException } from '@nestjs/common'
import { ObjectId } from 'mongodb'
import {
  ApartmentReviewsService,
  overallOf,
  shortName,
} from './apartment-reviews.service'

const APARTMENT_ID = new ObjectId()
const CONTRACT_ID = new ObjectId()
const TENANT = new ObjectId().toHexString()
const LANDLORD = 'landlord-1'

const input = {
  ratings: { responsiveness: 5, quality: 4, maintenance: 4, commitment: 5 },
  comment: 'Căn hộ sạch, chủ nhà hỗ trợ nhanh',
}

function setup(opts: {
  status?: string
  handoverStatus?: string
  reviews?: unknown[]
  matchedCount?: number
}) {
  const apartments = {
    aggregate: jest.fn(() => ({
      toArray: () => Promise.resolve([{ reviews: opts.reviews ?? [] }]),
    })),
    updateOne: jest.fn(() =>
      Promise.resolve({ matchedCount: opts.matchedCount ?? 1 })
    ),
  }
  const contracts = {
    findOne: jest.fn(() =>
      Promise.resolve({
        _id: CONTRACT_ID,
        propertyId: APARTMENT_ID.toHexString(),
        tenantId: TENANT,
        landlordId: LANDLORD,
        status: opts.status ?? 'completed',
      })
    ),
  }
  const moveOutHandovers = {
    findOne: jest.fn(() =>
      Promise.resolve(
        opts.handoverStatus ? { status: opts.handoverStatus } : null
      )
    ),
  }
  const users = {
    findOne: jest.fn(() => Promise.resolve({ fullName: 'Trần Minh Hiếu' })),
  }
  const service = new ApartmentReviewsService(
    apartments as never,
    contracts as never,
    moveOutHandovers as never,
    users as never
  )
  return { service, apartments }
}

describe('ApartmentReviewsService', () => {
  it('tính điểm tổng 5,4,4,5 = 4.5 và rút gọn tên', () => {
    expect(overallOf(input.ratings)).toBe(4.5)
    expect(shortName('Trần Minh Hiếu')).toBe('Trần Minh H.')
    expect(shortName('')).toBe('Khách thuê')
  })

  it('hợp đồng completed: $push có điều kiện chưa đánh giá và dưới trần', async () => {
    const { service, apartments } = setup({})
    const review = await service.create(
      CONTRACT_ID.toHexString(),
      input,
      TENANT
    )
    expect(review).toMatchObject({ overall: 4.5, authorName: 'Trần Minh H.' })
    expect(review).not.toHaveProperty('contractId')
    const [filter] = apartments.updateOne.mock.calls[0] as unknown as [
      Record<string, unknown>,
    ]
    expect(filter['reviews.contractId']).toEqual({
      $ne: CONTRACT_ID.toHexString(),
    })
    expect(filter['reviews.99']).toEqual({ $exists: false })
  })

  it('terminated và đã trả phòng: được đánh giá', async () => {
    const { service } = setup({
      status: 'terminated',
      handoverStatus: 'completed',
    })
    await expect(
      service.create(CONTRACT_ID.toHexString(), input, TENANT)
    ).resolves.toMatchObject({ overall: 4.5 })
  })

  it('hợp đồng active hoặc terminated chưa trả phòng: 409', async () => {
    await expect(
      setup({ status: 'active' }).service.create(
        CONTRACT_ID.toHexString(),
        input,
        TENANT
      )
    ).rejects.toBeInstanceOf(ConflictException)
    await expect(
      setup({
        status: 'terminated',
        handoverStatus: 'disputed',
      }).service.create(CONTRACT_ID.toHexString(), input, TENANT)
    ).rejects.toBeInstanceOf(ConflictException)
  })

  it('không phải khách thuê: 403', async () => {
    await expect(
      setup({}).service.create(CONTRACT_ID.toHexString(), input, LANDLORD)
    ).rejects.toBeInstanceOf(ForbiddenException)
  })

  it('đã đánh giá hoặc vượt trần: 409', async () => {
    await expect(
      setup({ matchedCount: 0 }).service.create(
        CONTRACT_ID.toHexString(),
        input,
        TENANT
      )
    ).rejects.toBeInstanceOf(ConflictException)
  })

  it('danh sách công khai: mới nhất trước, có trung bình, không lộ định danh', async () => {
    const make = (overall: number, date: string) => ({
      _id: new ObjectId(),
      authorId: 'SECRET-AUTHOR',
      authorName: 'Lê V.',
      targetUserId: 'SECRET-TARGET',
      contractId: 'SECRET-CONTRACT',
      comment: 'Ổn áp',
      ratings: {
        responsiveness: overall,
        quality: overall,
        maintenance: overall,
        commitment: overall,
      },
      overall,
      createdAt: new Date(date),
      updatedAt: new Date(date),
    })
    const { service } = setup({
      reviews: [make(4, '2026-01-01'), make(5, '2026-02-01')],
    })
    const result = await service.listForApartment(APARTMENT_ID.toHexString())
    expect(result.count).toBe(2)
    expect(result.items.map(item => item.overall)).toEqual([5, 4])
    expect(result.averages?.overall).toBe(4.5)
    expect(JSON.stringify(result)).not.toContain('SECRET')
  })

  it('chưa có đánh giá: averages null', async () => {
    const result = await setup({}).service.listForApartment(
      APARTMENT_ID.toHexString()
    )
    expect(result).toEqual({ items: [], count: 0, averages: null })
  })
})
