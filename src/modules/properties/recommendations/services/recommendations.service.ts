import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { ApartmentsService } from '../../services/apartments.service'
import { Apartment } from '../../schemas/apartment.schema'
import { RecommendDto } from '../dto/recommend.dto'
import { FeedbackDto, FeedbackType } from '../dto/feedback.dto'
import {
  RecommendationResult,
  FeedbackResponse,
  SyncResponse,
  RecommendationLocation,
  PersonalRecommendations,
  PersonalRecommendationItem,
} from '../interfaces/recommendation.interface'
import { NaiveBayesEngine } from '../engine/naive-bayes.engine'
import type { RecommendationHistory } from '../../../activity-log/schemas/activity-log.schema'
import { ActivityLog } from '../../../activity-log/schemas/activity-log.schema'
import { KindScopedActivityLogRepository } from '../../../activity-log/utils/kind-scoped-activity-log.repository'
import { toRecommendationHistory } from '../../../activity-log/utils/legacy-log.mapper'
import {
  ApartmentRecord,
  TrainingRecord,
  UserProfile,
  EngineConfig,
  RecommendationOutput,
} from '../engine/naive-bayes.types'
import { RecommendationConfigService } from './recommendation-config.service'
import { User, type RentalNeeds } from '../../../users/schemas/user.schema'
import { ObjectId } from 'mongodb'

/** Giả định tiền thuê chiếm 30% thu nhập: thu nhập ước tính = ngân sách / 0,3. */
export const BUDGET_TO_INCOME_RATIO = 0.3
/** Trần giá thuê ở lần gợi ý đầu, theo bội số ngân sách. */
export const RENT_CAP_STRICT = 1.2
/** Trần giá thuê khi nới điều kiện. */
export const RENT_CAP_RELAXED = 1.5
const MAX_REASON_TAGS = 2
/** Cửa sổ gộp các lần huấn luyện lại do tín hiệu ngầm. */
export const RETRAIN_DEBOUNCE_MS = 30_000

/** Tuổi tròn năm tính đến ngày `now`. */
export function ageFromBirthDate(birth: Date, now: Date = new Date()): number {
  let age = now.getFullYear() - birth.getFullYear()
  const beforeBirthday =
    now.getMonth() < birth.getMonth() ||
    (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate())
  if (beforeBirthday) age -= 1
  return age
}

@Injectable()
export class RecommendationsService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(RecommendationsService.name)
  private isModelTrained = false
  private retrainTimer: ReturnType<typeof setTimeout> | null = null

  /** Tập huấn luyện: facade trên `activity_logs` với kind 'recommendation' (không lẫn log khác). */
  private readonly historyRepository: KindScopedActivityLogRepository<RecommendationHistory>

  constructor(
    @InjectRepository(ActivityLog)
    activityLogRepository: Repository<ActivityLog>,
    private readonly apartmentsService: ApartmentsService,
    private readonly nbEngine: NaiveBayesEngine,
    private readonly configService: RecommendationConfigService,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>
  ) {
    this.historyRepository = new KindScopedActivityLogRepository(
      activityLogRepository,
      'recommendation',
      toRecommendationHistory
    )
  }

  async onApplicationBootstrap(): Promise<void> {
    try {
      this.logger.log('Initializing Native Naive Bayes recommendation model...')
      await this.retrainModel()
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      this.logger.warn(
        `Failed to initialize recommendation model on bootstrap: ${msg}`
      )
    }
  }

  onModuleDestroy(): void {
    if (this.retrainTimer) clearTimeout(this.retrainTimer)
    this.retrainTimer = null
  }

  /**
   * Hẹn huấn luyện lại sau RETRAIN_DEBOUNCE_MS. Các lần gọi trong lúc đang chờ
   * gộp vào cùng một lần, nên mô hình train lại tối đa một lần mỗi cửa sổ.
   */
  scheduleRetrain(): void {
    if (this.retrainTimer) return
    this.retrainTimer = setTimeout(() => {
      this.retrainTimer = null
      this.retrainModel().catch((error: unknown) => {
        const msg = error instanceof Error ? error.message : String(error)
        this.logger.warn(`Scheduled retrain failed: ${msg}`)
      })
    }, RETRAIN_DEBOUNCE_MS)
    this.retrainTimer.unref?.()
  }

  /**
   * Maps an Apartment entity into a ApartmentRecord for the Naive Bayes engine.
   */
  private mapApartmentToRecord(apt: Apartment): ApartmentRecord {
    const amenities = (apt.amenities || []).map(a => a.toLowerCase())
    const price = apt.priceMonthly || 0
    const demo = this.nbEngine.inferDemographics(price)

    const hasGym = amenities.some(
      a => a.includes('gym') || a.includes('bể bơi') || a.includes('pool')
    )
      ? 1
      : 0

    const hasParking = amenities.some(
      a =>
        a.includes('đỗ xe') ||
        a.includes('parking') ||
        a.includes('bãi đỗ') ||
        a.includes('xe')
    )
      ? 1
      : 0

    const aptId = apt._id ? apt._id.toString() : ''
    const title = apt.projectName || apt.title || 'Căn hộ chung cư'

    return {
      id: aptId,
      name: title,
      district: (apt.district || '').trim(),
      city: (apt.city || '').trim(),
      ward: (apt.ward || '').trim(),
      rent_price: price,
      min_income: demo.minIncome,
      target_age_min: demo.targetAgeMin,
      target_age_max: demo.targetAgeMax,
      rooms: apt.bedrooms || 1,
      has_gym: hasGym,
      has_parking: hasParking,
      image_url:
        (apt.gallery && apt.gallery.length > 0 ? apt.gallery[0] : '') || '',
      ...(apt.landlordId ? { landlord_id: String(apt.landlordId) } : {}),
    }
  }

  /**
   * Retrains the Naive Bayes engine using real database apartments and historical records,
   * applying the active engine strategy and hyperparameters from RecommendationConfigService.
   */
  public async retrainModel(): Promise<{
    apartmentCount: number
    historyRecords: number
  }> {
    const allApartments = await this.apartmentsService.findAll()
    const availableApartments = allApartments.filter(
      apt => apt.status === 'available'
    )

    const apartmentRecords: ApartmentRecord[] = availableApartments.map(apt =>
      this.mapApartmentToRecord(apt)
    )

    const dbHistories = await this.historyRepository.find()
    const trainingRecords: TrainingRecord[] = dbHistories.map(h => ({
      user_age: h.userAge,
      user_income: h.userIncome,
      preferred_district: h.preferredDistrict,
      preferred_bedrooms: h.preferredBedrooms,
      requires_gym: h.requiresGym,
      requires_parking: h.requiresParking,
      rented_apartment_id: h.rentedApartmentId,
    }))

    // Load active engine strategy and hyperparameters with resilient fallback
    let engineConfig: EngineConfig = {
      strategy: 'hybrid',
      alpha: 1.0,
      nbWeight: 0.5,
      ruleWeight: 0.5,
    }

    try {
      const activeConfig = await this.configService.getConfig()
      if (activeConfig) {
        engineConfig = {
          strategy: activeConfig.strategy,
          alpha: activeConfig.alpha,
          nbWeight: activeConfig.nbWeight,
          ruleWeight: activeConfig.ruleWeight,
        }
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      this.logger.warn(
        `Failed to retrieve recommendation engine config: ${msg}. Falling back to default hybrid config.`
      )
    }

    this.nbEngine.train(apartmentRecords, trainingRecords, engineConfig)
    this.isModelTrained = true

    this.logger.log(
      `Model retrained: ${apartmentRecords.length} available apartments, ${trainingRecords.length} history records using strategy '${engineConfig.strategy}'.`
    )

    return {
      apartmentCount: apartmentRecords.length,
      historyRecords: trainingRecords.length,
    }
  }

  /**
   * Main recommendation entry point.
   */
  async recommend(dto: RecommendDto): Promise<RecommendationResult[]> {
    if (!this.isModelTrained) {
      await this.retrainModel()
    }

    const userProfile: UserProfile = {
      age: dto.age,
      income: dto.income,
      preferred_district: dto.preferred_district,
      preferred_city: dto.preferred_city ?? '',
      rooms: dto.rooms,
      has_gym: Boolean(dto.has_gym),
      has_parking: Boolean(dto.has_parking),
    }

    const recommendations = this.nbEngine.recommend(userProfile, 5)

    return recommendations.map(rec => ({
      id: rec.id,
      name: rec.name,
      district: rec.district,
      city: rec.city,
      ward: rec.ward,
      rent_price: rec.rent_price,
      rooms: rec.rooms,
      has_gym: rec.has_gym,
      has_parking: rec.has_parking,
      image_url: rec.image_url,
      match_score: rec.match_score,
      reasons: rec.reasons,
      confidence: rec.confidence,
      contributions: rec.contributions,
    }))
  }

  /**
   * Gợi ý cá nhân theo nhu cầu thuê đã lưu của người dùng [uc_search_apartment].
   * Lần đầu lọc theo trần ngân sách x RENT_CAP_STRICT; không có căn nào thì nới
   * lên RENT_CAP_RELAXED (relaxed = true). Không gợi ý căn do chính người dùng đăng.
   */
  async recommendForUser(
    userId: string,
    limit = 6
  ): Promise<PersonalRecommendations> {
    const user = ObjectId.isValid(userId)
      ? await this.userRepository.findOne({
          where: { _id: new ObjectId(userId) },
        })
      : null
    const needs = user?.rentalNeeds
    if (!needs) return { hasNeeds: false, relaxed: false, items: [] }

    if (!this.isModelTrained) {
      await this.retrainModel()
    }

    const age = user.dateOfBirth
      ? ageFromBirthDate(new Date(user.dateOfBirth))
      : this.nbEngine.getDefaultAge()
    const profile: UserProfile = {
      age,
      income: Math.round(needs.monthlyBudget / BUDGET_TO_INCOME_RATIO),
      preferred_district: needs.ward,
      preferred_city: needs.city,
      rooms: needs.bedrooms,
      has_gym: needs.needsGym,
      has_parking: needs.needsParking,
    }
    const run = (cap: number): RecommendationOutput[] =>
      this.nbEngine.recommend(profile, limit, {
        maxRent: needs.monthlyBudget * cap,
        excludeLandlordId: userId,
      })

    let relaxed = false
    let results = run(RENT_CAP_STRICT)
    if (results.length === 0) {
      relaxed = true
      results = run(RENT_CAP_RELAXED)
    }

    return {
      hasNeeds: true,
      relaxed,
      items: results.map(
        (rec): PersonalRecommendationItem => ({
          id: rec.id,
          name: rec.name,
          district: rec.district,
          city: rec.city,
          ward: rec.ward,
          rent_price: rec.rent_price,
          rooms: rec.rooms,
          ...(rec.image_url ? { image_url: rec.image_url } : {}),
          reasons: toReasonTags(rec, needs),
        })
      ),
    }
  }

  /**
   * Records user feedback and performs online learning.
   */
  async feedback(dto: FeedbackDto): Promise<FeedbackResponse> {
    if (dto.feedback_type === FeedbackType.LIKE) {
      const historyEntity = this.historyRepository.create({
        userAge: dto.age,
        userIncome: dto.income,
        // Cùng khóa khu vực với engine: phường nếu có, không thì Tỉnh/Thành
        preferredDistrict: dto.preferred_district || dto.preferred_city || '',
        preferredBedrooms: dto.rooms,
        requiresGym: dto.has_gym ? 1 : 0,
        requiresParking: dto.has_parking ? 1 : 0,
        rentedApartmentId: dto.apartment_id,
        satisfactionScore: 5.0,
      })

      await this.historyRepository.save(historyEntity)
      const { historyRecords } = await this.retrainModel()

      return {
        status: 'success',
        message:
          "Feedback 'like' recorded successfully and model retrained on-the-fly.",
        history_records: historyRecords,
      }
    }

    const currentCount = await this.historyRepository.count()
    return {
      status: 'success',
      message: "Feedback 'dislike' recorded successfully.",
      history_records: currentCount,
    }
  }

  /**
   * Danh sách Tỉnh/Thành và Phường đang có căn hộ trống, để khảo sát chỉ
   * hiện các lựa chọn thực sự có dữ liệu (địa chỉ 2 cấp mới).
   */
  async getLocations(): Promise<RecommendationLocation[]> {
    const all = await this.apartmentsService.findAll()
    const groups = new Map<
      string,
      { city: string; count: number; wards: Map<string, number> }
    >()
    for (const apt of all) {
      if (apt.status !== 'available') continue
      const city = (apt.city || '').trim()
      if (!city) continue
      const key = NaiveBayesEngine.normalizePlace(city)
      const group = groups.get(key) ?? { city, count: 0, wards: new Map() }
      // Ưu tiên nhãn đầy đủ "Thành phố …" khi dữ liệu lẫn hai cách ghi
      if (city.length > group.city.length) group.city = city
      group.count += 1
      const ward = (apt.ward || apt.district || '').trim()
      if (ward) group.wards.set(ward, (group.wards.get(ward) ?? 0) + 1)
      groups.set(key, group)
    }
    return [...groups.values()]
      .sort((a, b) => b.count - a.count || a.city.localeCompare(b.city, 'vi'))
      .map(g => ({
        city: g.city,
        count: g.count,
        wards: [...g.wards.entries()]
          .sort((a, b) => a[0].localeCompare(b[0], 'vi'))
          .map(([name, count]) => ({ name, count })),
      }))
  }

  /**
   * Admin endpoint to sync data and trigger retraining.
   */
  async sync(): Promise<SyncResponse> {
    const { apartmentCount } = await this.retrainModel()
    return {
      status: 'success',
      message: 'Apartment data synced and model retrained successfully',
      apartments_loaded: apartmentCount,
    }
  }
}

/**
 * Lý do gợi ý bằng ngôn ngữ thường, tính từ dữ liệu căn và nhu cầu đã lưu.
 * Lấy tối đa 2 nhãn theo thứ tự ưu tiên cố định.
 */
export function toReasonTags(
  rec: {
    rent_price: number
    rooms: number
    ward: string
    district: string
    has_gym: boolean
    has_parking: boolean
  },
  needs: Pick<
    RentalNeeds,
    'monthlyBudget' | 'ward' | 'bedrooms' | 'needsGym' | 'needsParking'
  >
): string[] {
  const wantedWard = NaiveBayesEngine.normalizePlace(needs.ward)
  const aptArea = NaiveBayesEngine.normalizePlace(
    rec.ward || rec.district.split(',')[0]
  )
  const candidates: Array<[boolean, string]> = [
    [rec.rent_price <= needs.monthlyBudget, 'Trong ngân sách'],
    [wantedWard !== '' && wantedWard === aptArea, 'Đúng khu vực'],
    [rec.rooms >= needs.bedrooms, 'Đủ số phòng'],
    [needs.needsParking && rec.has_parking, 'Có chỗ đỗ xe'],
    [needs.needsGym && rec.has_gym, 'Có phòng gym'],
  ]
  return candidates
    .filter(([ok]) => ok)
    .map(([, label]) => label)
    .slice(0, MAX_REASON_TAGS)
}
