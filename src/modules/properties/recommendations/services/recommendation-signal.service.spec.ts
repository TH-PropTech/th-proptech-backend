import { ObjectId } from 'mongodb'
import { RecommendationSignalService } from './recommendation-signal.service'
import { RecommendationsService } from './recommendations.service'
import { NaiveBayesEngine } from '../engine/naive-bayes.engine'

describe('RecommendationSignalService [uc_search_apartment]', () => {
  const userId = new ObjectId().toString()
  const needs = {
    monthlyBudget: 6_000_000,
    city: 'Thành phố Hồ Chí Minh',
    ward: 'Phường Bến Nghé',
    bedrooms: 2,
    needsGym: false,
    needsParking: true,
    updatedAt: new Date(),
  }
  let activityRepo: {
    countBy: jest.Mock
    save: jest.Mock
  }
  let userRepo: { findOne: jest.Mock }
  let recommendations: { scheduleRetrain: jest.Mock }
  let service: RecommendationSignalService

  beforeEach(() => {
    activityRepo = {
      countBy: jest.fn().mockResolvedValue(0),
      save: jest
        .fn()
        .mockImplementation((row: Record<string, unknown>) =>
          Promise.resolve({ _id: new ObjectId(), ...row })
        ),
    }
    userRepo = {
      findOne: jest.fn().mockResolvedValue({
        _id: new ObjectId(userId),
        rentalNeeds: needs,
      }),
    }
    recommendations = { scheduleRetrain: jest.fn() }
    service = new RecommendationSignalService(
      activityRepo as never,
      userRepo as never,
      new NaiveBayesEngine(),
      recommendations as unknown as RecommendationsService
    )
  })

  it('records a training sample with the saved needs and schedules a retrain', async () => {
    await service.record(userId, 'apt-1', 'favorite')

    expect(activityRepo.countBy).toHaveBeenCalledWith({
      userId,
      action: 'favorite',
      rentedApartmentId: 'apt-1',
      kind: 'recommendation',
    })
    expect(activityRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'recommendation',
        userId,
        action: 'favorite',
        userAge: 28,
        userIncome: 20_000_000,
        preferredDistrict: 'Phường Bến Nghé',
        preferredBedrooms: 2,
        requiresGym: 0,
        requiresParking: 1,
        rentedApartmentId: 'apt-1',
      })
    )
    expect(recommendations.scheduleRetrain).toHaveBeenCalledTimes(1)
  })

  it('falls back to the city when no ward was chosen', async () => {
    userRepo.findOne.mockResolvedValue({
      _id: new ObjectId(userId),
      rentalNeeds: { ...needs, ward: '' },
    })
    await service.record(userId, 'apt-1', 'booking')
    expect(activityRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ preferredDistrict: 'Thành phố Hồ Chí Minh' })
    )
  })

  it('skips users without saved needs', async () => {
    userRepo.findOne.mockResolvedValue({ _id: new ObjectId(userId) })
    await service.record(userId, 'apt-1', 'booking')
    expect(activityRepo.save).not.toHaveBeenCalled()
    expect(recommendations.scheduleRetrain).not.toHaveBeenCalled()
  })

  it('does not record the same user/apartment/action twice', async () => {
    activityRepo.countBy.mockResolvedValue(1)
    await service.record(userId, 'apt-1', 'favorite')
    expect(activityRepo.save).not.toHaveBeenCalled()
  })

  it('never throws when the repository fails', async () => {
    activityRepo.save.mockRejectedValue(new Error('db down'))
    await expect(
      service.record(userId, 'apt-1', 'application')
    ).resolves.toBeUndefined()
    expect(recommendations.scheduleRetrain).not.toHaveBeenCalled()
  })
})

describe('RecommendationsService.scheduleRetrain', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('retrains at most once per 30s window', async () => {
    vi.useFakeTimers()
    const service = Object.create(
      RecommendationsService.prototype
    ) as RecommendationsService
    const retrain = vi
      .fn()
      .mockResolvedValue({ apartmentCount: 0, historyRecords: 0 })
    Object.assign(service, { retrainTimer: null, retrainModel: retrain })

    service.scheduleRetrain()
    service.scheduleRetrain()
    service.scheduleRetrain()
    await vi.advanceTimersByTimeAsync(29_999)
    expect(retrain).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(retrain).toHaveBeenCalledTimes(1)

    service.scheduleRetrain()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(retrain).toHaveBeenCalledTimes(2)
    service.onModuleDestroy()
  })
})
