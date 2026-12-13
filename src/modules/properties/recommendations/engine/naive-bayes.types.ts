/**
 * Type definitions for the Naive Bayes recommendation engine.
 *
 * These interfaces mirror the data structures used by the Python
 * `ApartmentRecommender` (recommender.py) — ported to TypeScript.
 */

export type EngineStrategy = 'hybrid' | 'map' | 'weighted' | 'map-weighted'

export interface EngineConfig {
  strategy: EngineStrategy
  alpha: number
  nbWeight: number
  ruleWeight: number
}

/** A flattened apartment record used by the NB model. */
export interface ApartmentRecord {
  id: string
  name: string
  /** Quận cũ (có thể rỗng với địa chỉ 2 cấp mới). */
  district: string
  /** Tỉnh/Thành (địa chỉ 2 cấp mới). */
  city?: string
  /** Phường/Xã/Đặc khu (địa chỉ 2 cấp mới). */
  ward?: string
  rent_price: number
  min_income: number
  target_age_min: number
  target_age_max: number
  rooms: number
  has_gym: number // 0 | 1
  has_parking: number // 0 | 1
  image_url: string
  /** Chủ nhà đăng tin; dùng để không gợi ý căn của chính người xem. */
  landlord_id?: string
}

/** A single training record from rental history. */
export interface TrainingRecord {
  user_age: number
  user_income: number
  preferred_district: string
  preferred_bedrooms: number
  requires_gym: number // 0 | 1
  requires_parking: number // 0 | 1
  rented_apartment_id: string
}

/** Gaussian (mean, variance) for a continuous feature. */
export interface GaussianStats {
  mean: number
  var: number
}

/** Frequency counts for a categorical feature with Laplace smoothing. */
export interface CategoricalStats {
  counts: Record<string, number>
  total: number
}

/** Per-apartment trained parameters. */
export interface ApartmentModelParams {
  prior: number
  gaussian: {
    age: GaussianStats
    income: GaussianStats
  }
  categorical: {
    district: CategoricalStats
    rooms: CategoricalStats
    gym: CategoricalStats
    parking: CategoricalStats
  }
}

/** Tùy chọn lọc cứng thêm cho một lần gợi ý. */
export interface RecommendOptions {
  /** Trần giá thuê; khi có, thay cho mặc định 50% thu nhập. */
  maxRent?: number
  /** Bỏ các căn do người dùng này đăng tin. */
  excludeLandlordId?: string
}

/** User profile input for the recommendation engine. */
export interface UserProfile {
  age: number
  income: number
  /** Phường (hoặc quận cũ) mong muốn; rỗng = bất kỳ phường nào. */
  preferred_district: string
  /** Tỉnh/Thành mong muốn; khi có, căn hộ khác Tỉnh/Thành bị loại. */
  preferred_city?: string
  rooms: number
  has_gym: boolean
  has_parking: boolean
}

/** Per-pillar contribution percentages in a recommendation. */
export interface RecommendationContributions {
  finance: number
  location: number
  demographics: number
  amenities: number
}

/** A single recommendation result. */
export interface RecommendationOutput {
  id: string
  name: string
  /** Nhãn khu vực hiển thị: Phường (hoặc quận cũ), Tỉnh/Thành. */
  district: string
  city: string
  ward: string
  rent_price: number
  rooms: number
  has_gym: boolean
  has_parking: boolean
  image_url: string
  match_score: number
  reasons: string[]
  confidence: 'Cao' | 'Trung bình' | 'Thấp'
  contributions: RecommendationContributions
}
