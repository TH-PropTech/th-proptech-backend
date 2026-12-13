export interface RecommendationContribution {
  finance: number
  location: number
  demographics: number
  amenities: number
}

export interface RecommendationResult {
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
  image_url?: string
  match_score: number
  reasons: string[]
  confidence: 'Cao' | 'Trung bình' | 'Thấp'
  contributions: RecommendationContribution
}

export interface FeedbackResponse {
  status: string
  message: string
  history_records?: number
}

export interface SyncResponse {
  status: string
  message: string
  apartments_loaded: number
}

export interface RecommendationLocation {
  city: string
  count: number
  wards: Array<{ name: string; count: number }>
}

/**
 * Căn hộ trong gợi ý cá nhân: chỉ thông tin hiển thị, không lộ điểm số,
 * độ tin cậy hay thành phần điểm của mô hình.
 */
export interface PersonalRecommendationItem {
  id: string
  name: string
  /** Nhãn khu vực hiển thị: Phường (hoặc quận cũ), Tỉnh/Thành. */
  district: string
  city: string
  ward: string
  rent_price: number
  rooms: number
  image_url?: string
  /** Tối đa 2 nhãn ngắn, ví dụ "Trong ngân sách", "Đúng khu vực". */
  reasons: string[]
}

export interface PersonalRecommendations {
  /** Người dùng đã lưu nhu cầu thuê hay chưa. */
  hasNeeds: boolean
  /** Kết quả có phải sau khi nới trần giá hay không. */
  relaxed: boolean
  items: PersonalRecommendationItem[]
}
