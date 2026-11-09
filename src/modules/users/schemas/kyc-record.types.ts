import type { ObjectId } from 'typeorm'

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-KYC: hồ sơ KYC nay nhúng trong `User.kyc` (`KycInfo`, migration 026).
 * Giữ class này làm kiểu hình JSON trả về; không còn `forFeature`. Collection
 * `kyc_records` được giữ nguyên làm nguồn/đường lùi, không xóa.
 */
export class KycRecord {
  _id!: ObjectId

  /** ID người dùng nộp hồ sơ KYC */
  userId!: string

  /** Số CCCD/CMND */
  idCardNumber!: string

  /** URL ảnh mặt trước CCCD */
  frontCardUrl!: string

  /** URL ảnh mặt sau CCCD */
  backCardUrl!: string

  /** URL ảnh selfie xác thực khuôn mặt */
  selfieUrl!: string

  /** Họ tên trích xuất từ OCR */
  fullName?: string

  /** Ngày sinh trích xuất từ OCR */
  dateOfBirth?: string

  /** Giới tính trích xuất từ OCR */
  gender?: string

  /** Quốc tịch trích xuất từ OCR */
  nationality?: string

  /** Quê quán trích xuất từ OCR */
  placeOfOrigin?: string

  /** Nơi thường trú trích xuất từ OCR */
  placeOfResidence?: string

  /** Tỷ lệ khớp OCR so với dữ liệu selfie (0-100) */
  ocrMatchRate?: number

  /** Ngày cấp CCCD (trích xuất từ OCR mặt sau) */
  issueDate?: string

  /** Nơi cấp CCCD (trích xuất từ OCR mặt sau) */
  placeOfIssue?: string

  /** Kết quả so khớp khuôn mặt selfie vs CCCD */
  faceMatchResult?: boolean

  /** Kết quả Liveness Detection (thật/giả) */
  livenessResult?: boolean

  /** Điểm Anti-Spoofing (0.0 - 1.0) */
  spoofScore?: number

  /**
   * Trạng thái KYC:
   * - pending: Đã nộp, chờ xử lý
   * - verified: Đã xác minh thành công
   * - rejected: Bị từ chối
   */
  status!: 'pending' | 'verified' | 'rejected'

  /** Lý do từ chối (nếu có) */
  rejectedReason!: string | null

  /** Thời điểm xác minh thành công */
  verifiedAt!: Date | null

  /** ID nhân viên/admin đã duyệt (để audit trail) */
  reviewedBy?: string | null

  createdAt!: Date

  updatedAt!: Date
}
