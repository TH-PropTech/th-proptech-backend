import { Test, TestingModule } from '@nestjs/testing'
import { BadRequestException, ValidationPipe } from '@nestjs/common'
import { MyRecommendationsQueryDto } from '../dto/my-recommendations.dto'
import { RecommendationsController } from './recommendations.controller'
import { RecommendationsService } from '../services/recommendations.service'
import { RecommendationConfigService } from '../services/recommendation-config.service'
import { RecommendDto } from '../dto/recommend.dto'
import { FeedbackDto, FeedbackType } from '../dto/feedback.dto'
import { UpdateEngineConfigDto } from '../dto/update-engine-config.dto'
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard'
import { RolesGuard } from '../../../../common/guards/roles.guard'
import {
  RecommendationResult,
  FeedbackResponse,
  SyncResponse,
} from '../interfaces/recommendation.interface'
import type { RecommendationConfigView } from '../../mappers/recommendation-config.mapper'

describe('RecommendationsController', () => {
  let controller: RecommendationsController

  const mockRecommendations: RecommendationResult[] = [
    {
      id: 'apt1',
      name: 'Vinhomes Central Park',
      district: 'Bình Thạnh',
      city: 'Thành phố Hồ Chí Minh',
      ward: 'Phường Thạnh Mỹ Tây',
      rent_price: 18_000_000,
      rooms: 2,
      has_gym: true,
      has_parking: true,
      image_url: 'https://example.com/vinhomes.jpg',
      match_score: 92.5,
      reasons: ['Giá thuê chỉ chiếm 36% thu nhập', 'Đúng Bình Thạnh đã chọn'],
      confidence: 'Cao',
      contributions: {
        finance: 85,
        location: 100,
        demographics: 80,
        amenities: 100,
      },
    },
  ]

  const mockConfig: Partial<RecommendationConfigView> = {
    configId: 'global',
    strategy: 'hybrid',
    alpha: 1.0,
    nbWeight: 0.5,
    ruleWeight: 0.5,
    updatedAt: new Date(),
    updatedBy: 'admin@th-proptech.vn',
  }

  const mockConfigService = {
    getConfig: jest.fn().mockResolvedValue(mockConfig),
    updateConfig: jest.fn().mockResolvedValue({
      ...mockConfig,
      strategy: 'map',
      alpha: 2.0,
      nbWeight: 0.6,
      ruleWeight: 0.4,
    }),
  }

  const mockService = {
    recommend: jest
      .fn<Promise<RecommendationResult[]>, [RecommendDto]>()
      .mockResolvedValue(mockRecommendations),
    feedback: jest
      .fn<Promise<FeedbackResponse>, [FeedbackDto]>()
      .mockResolvedValue({
        status: 'success',
        message: 'Feedback recorded successfully.',
        history_records: 100,
      }),
    sync: jest.fn<Promise<SyncResponse>, []>().mockResolvedValue({
      status: 'success',
      message: 'Apartment data synced and model retrained successfully',
      apartments_loaded: 25,
    }),
    recommendForUser: jest.fn().mockResolvedValue({
      hasNeeds: true,
      relaxed: false,
      items: [],
    }),
    retrainModel: jest.fn().mockResolvedValue({
      apartmentCount: 25,
      historyRecords: 100,
    }),
  }

  beforeEach(async () => {
    jest.clearAllMocks()

    const module: TestingModule = await Test.createTestingModule({
      controllers: [RecommendationsController],
      providers: [
        {
          provide: RecommendationsService,
          useValue: mockService,
        },
        {
          provide: RecommendationConfigService,
          useValue: mockConfigService,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile()

    controller = module.get<RecommendationsController>(
      RecommendationsController
    )
  })

  it('should call service.recommend and return recommendation results', async () => {
    const dto: RecommendDto = {
      age: 28,
      income: 50_000_000,
      preferred_district: 'Bình Thạnh',
      rooms: 2,
      has_gym: true,
      has_parking: true,
    }

    const result = await controller.recommend(dto)
    expect(mockService.recommend).toHaveBeenCalledWith(dto)
    expect(result).toEqual(mockRecommendations)
  })

  it('should call service.feedback and return feedback response', async () => {
    const dto: FeedbackDto = {
      apartment_id: 'apt1',
      age: 28,
      income: 50_000_000,
      preferred_district: 'Bình Thạnh',
      rooms: 2,
      has_gym: true,
      has_parking: true,
      feedback_type: FeedbackType.LIKE,
    }

    const result = await controller.feedback(dto)
    expect(mockService.feedback).toHaveBeenCalledWith(dto)
    expect(result.status).toBe('success')
  })

  it('should call service.sync and return sync response', async () => {
    const result = await controller.sync()
    expect(mockService.sync).toHaveBeenCalled()
    expect(result.status).toBe('success')
    expect(result.apartments_loaded).toBe(25)
  })

  it('should call configService.getConfig and return engine config', async () => {
    const result = await controller.getEngineConfig()
    expect(mockConfigService.getConfig).toHaveBeenCalled()
    expect(result).toEqual(mockConfig)
  })

  it('should call configService.updateConfig and retrainModel on update', async () => {
    const dto: UpdateEngineConfigDto = {
      strategy: 'map',
      alpha: 2.0,
      nbWeight: 0.6,
      ruleWeight: 0.4,
    }
    const result = await controller.updateEngineConfig(dto, 'admin@test.com')
    expect(mockConfigService.updateConfig).toHaveBeenCalledWith(
      dto,
      'admin@test.com'
    )
    expect(mockService.retrainModel).toHaveBeenCalled()
    expect(result.strategy).toBe('map')
  })

  describe('GET /recommendations/me [uc_search_apartment]', () => {
    it('passes the user id and default limit 6 to the service', async () => {
      const res = await controller.myRecommendations('u1', {})
      expect(mockService.recommendForUser).toHaveBeenCalledWith('u1', 6)
      expect(res).toEqual({ hasNeeds: true, relaxed: false, items: [] })
    })

    it('passes an explicit limit', async () => {
      await controller.myRecommendations('u1', { limit: 3 })
      expect(mockService.recommendForUser).toHaveBeenCalledWith('u1', 3)
    })

    it('requires JwtAuthGuard', () => {
      const guards = Reflect.getMetadata(
        '__guards__',
        // eslint-disable-next-line @typescript-eslint/unbound-method -- chỉ đọc metadata decorator
        RecommendationsController.prototype.myRecommendations
      ) as unknown[]
      expect(guards).toContain(JwtAuthGuard)
    })

    it.each([0, 13, 50])('rejects limit=%s', async limit => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      })
      await expect(
        pipe.transform(
          { limit: String(limit) },
          { type: 'query', metatype: MyRecommendationsQueryDto }
        )
      ).rejects.toBeInstanceOf(BadRequestException)
    })
  })
})
