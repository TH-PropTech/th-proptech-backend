import { Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { ObjectId } from 'mongodb'
import { User } from '../../../users/schemas/user.schema'
import {
  ActivityLog,
  type RecommendationHistory,
} from '../../../activity-log/schemas/activity-log.schema'
import { KindScopedActivityLogRepository } from '../../../activity-log/utils/kind-scoped-activity-log.repository'
import { toRecommendationHistory } from '../../../activity-log/utils/legacy-log.mapper'
import { NaiveBayesEngine } from '../engine/naive-bayes.engine'
import {
  BUDGET_TO_INCOME_RATIO,
  RecommendationsService,
  ageFromBirthDate,
} from './recommendations.service'

/** Hành vi của người dùng được dùng làm tín hiệu "quan tâm" cho mô hình gợi ý. */
export type RecommendationSignalAction = 'favorite' | 'booking' | 'application'

/**
 * Ghi mẫu huấn luyện từ hành vi thật (yêu thích, đặt lịch xem, nộp hồ sơ thuê)
 * kèm nhu cầu thuê đã lưu [uc_search_apartment]. Mỗi cặp (người dùng, căn hộ,
 * hành vi) ghi tối đa một lần. Không bao giờ ném lỗi ra luồng gọi.
 */
@Injectable()
export class RecommendationSignalService {
  private readonly logger = new Logger(RecommendationSignalService.name)
  private readonly historyRepository: KindScopedActivityLogRepository<RecommendationHistory>

  constructor(
    @InjectRepository(ActivityLog)
    activityLogRepository: Repository<ActivityLog>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly nbEngine: NaiveBayesEngine,
    private readonly recommendationsService: RecommendationsService
  ) {
    this.historyRepository = new KindScopedActivityLogRepository(
      activityLogRepository,
      'recommendation',
      toRecommendationHistory
    )
  }

  /** Gọi kiểu fire-and-forget: `void signals.record(...)`. */
  async record(
    userId: string,
    apartmentId: string,
    action: RecommendationSignalAction
  ): Promise<void> {
    try {
      if (!ObjectId.isValid(userId) || !apartmentId) return
      const user = await this.userRepository.findOne({
        where: { _id: new ObjectId(userId) },
      })
      const needs = user?.rentalNeeds
      if (!needs) return

      const existing = await this.historyRepository.count({
        where: { userId, action, rentedApartmentId: apartmentId },
      })
      if (existing > 0) return

      await this.historyRepository.save(
        this.historyRepository.create({
          userId,
          action,
          userAge: user.dateOfBirth
            ? ageFromBirthDate(new Date(user.dateOfBirth))
            : this.nbEngine.getDefaultAge(),
          userIncome: Math.round(needs.monthlyBudget / BUDGET_TO_INCOME_RATIO),
          // Cùng khóa khu vực với gợi ý: phường nếu có, không thì Tỉnh/Thành
          preferredDistrict: needs.ward || needs.city,
          preferredBedrooms: needs.bedrooms,
          requiresGym: needs.needsGym ? 1 : 0,
          requiresParking: needs.needsParking ? 1 : 0,
          rentedApartmentId: apartmentId,
        })
      )
      this.recommendationsService.scheduleRetrain()
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      this.logger.warn(
        `Failed to record recommendation signal '${action}': ${msg}`
      )
    }
  }
}
