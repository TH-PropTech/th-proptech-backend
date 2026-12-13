import { DeviceStatus } from '../../auth/enums/device-status.enum'
import {
  Entity,
  ObjectIdColumn,
  ObjectId,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  AfterLoad,
} from 'typeorm'

export enum UserStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
  SUSPENDED = 'suspended',
}

export type UserRoleName = 'tenant' | 'landlord' | 'staff' | 'admin'

/** Tập vai trò của tài khoản công khai: vừa thuê vừa cho thuê. */
export const CUSTOMER_ROLES: readonly UserRoleName[] = ['tenant', 'landlord']

const VALID_ROLE_SETS: readonly (readonly UserRoleName[])[] = [
  CUSTOMER_ROLES,
  ['staff'],
  ['admin'],
]

/** Chỉ nhận ba tập: khách hàng (tenant + landlord), staff, admin. Vai nội bộ không trộn với vai khách hàng. */
export function isValidRoles(roles: unknown): roles is UserRoleName[] {
  return (
    Array.isArray(roles) &&
    VALID_ROLE_SETS.some(
      set =>
        set.length === roles.length &&
        set.every(r => (roles as unknown[]).includes(r))
    )
  )
}

/** Trả về bản sao theo thứ tự chuẩn; ném `INVALID_ROLES` nếu tập không hợp lệ. */
export function assertValidRoles(roles: unknown): UserRoleName[] {
  if (!isValidRoles(roles)) {
    throw new Error('INVALID_ROLES')
  }
  const set = VALID_ROLE_SETS.find(s => s.every(r => roles.includes(r)))
  return [...(set ?? roles)]
}

export interface UserProfile {
  firstName: string
  lastName: string
  avatar?: string
}

export interface PinInfo {
  hash: string
  setAt: Date
}

/**
 * Thiết bị Smart OTP đã liên kết, nhúng trong `User.smartOTP.devices[]`
 * (thay thế collection `device_bindings`). Khóa duy nhất trong mảng: `deviceId`.
 * Chỉ được ghi bằng toán tử nguyên tử ($push có điều kiện / $set vị trí / $pull).
 */
export interface DeviceBindingInfo {
  /** `_id` cũ của device_bindings (migration 007) hoặc id sinh khi bind mới. */
  bindingId?: ObjectId
  deviceId: string
  deviceName: string
  publicKey: string
  /** Giá trị của enum DeviceStatus (PENDING | ACTIVE | BLOCKED). */
  status: string
  createdAt: Date
  updatedAt: Date
}

export interface SmartOtpInfo {
  enabled: boolean
  maxDevices: number
  registeredDevices: number
  lockedUntil?: Date
  otpAttempts: number
  lastOtpAt?: Date
  devices?: DeviceBindingInfo[]
}

export interface TwoFactorInfo {
  enabled: boolean
  secret?: string
  enabledAt?: Date
  backupCodes?: string[]
}

export interface UserPreferences {
  fontSize: 'compact' | 'default' | 'large'
}

/**
 * Nhu cầu thuê nhà người dùng khai trong hồ sơ, dùng cho gợi ý căn hộ.
 * Mỗi người dùng tối đa một bản; lưu lần mới thay nguyên object.
 */
export interface RentalNeeds {
  /** Ngân sách thuê mỗi tháng (VND). */
  monthlyBudget: number
  /** Tỉnh/Thành mong muốn (địa chỉ 2 cấp mới). */
  city: string
  /** Phường mong muốn; chuỗi rỗng = bất kỳ phường nào. */
  ward: string
  bedrooms: number
  needsGym: boolean
  needsParking: boolean
  updatedAt: Date
}

export interface NotificationPreferences {
  email: boolean
  push: boolean
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  email: true,
  push: true,
}

export interface DigitalSignatureInfo {
  certificateDn?: string // Distinguished Name của chứng thư số
  serialNumber?: string // Số serial của chứng thư số
  validFrom?: Date // Ngày bắt đầu hiệu lực
  validTo?: Date // Ngày hết hạn hiệu lực
  provider?: string // Nhà cung cấp dịch vụ (ví dụ: VNPT SmartCA)
  status: 'active' | 'suspended' | 'expired' | 'revoked'
}

/**
 * Hồ sơ KYC nhúng trong `User.kyc` (thay thế collection `kyc_records`, migration 026).
 * `recordId` là `_id` cũ của `kyc_records`: id công khai của `GET/PATCH /kyc/:id` và
 * `/kyc/:id/media/:field` vẫn tra được qua `kyc.recordId`. Chỉ ghi bằng `updateOne`
 * với toán tử nguyên tử (`$set` theo trường `kyc.*`), không `save(User)` toàn document.
 * Mọi đọc/liệt kê KYC đi qua truy vấn thô (aggregate) vì `User` bỏ `kyc` khi nạp entity.
 */
export interface KycInfo {
  /** `_id` cũ của `kyc_records` (hoặc id sinh khi nộp mới). */
  recordId: ObjectId
  idCardNumber: string
  frontCardUrl: string
  backCardUrl: string
  selfieUrl: string
  fullName?: string
  dateOfBirth?: string
  gender?: string
  nationality?: string
  placeOfOrigin?: string
  placeOfResidence?: string
  ocrMatchRate?: number
  issueDate?: string
  placeOfIssue?: string
  faceMatchResult?: boolean
  livenessResult?: boolean
  spoofScore?: number
  status: 'pending' | 'verified' | 'rejected'
  rejectedReason: string | null
  verifiedAt: Date | null
  reviewedBy?: string | null
  createdAt: Date
  updatedAt: Date
}

export interface KycUpdateRequest {
  status: 'pending' | 'approved' | 'rejected'
  rejectReason?: string | null
  requestedAt: Date
  reviewedAt?: Date
  newData: {
    fullName?: string
    phone?: string
    profile?: UserProfile
    walletAddress?: string
    digitalSignature?: DigitalSignatureInfo
    kycData?: unknown
  }
}

@Entity('users')
export class User {
  @ObjectIdColumn()
  _id!: ObjectId

  // ── BASIC INFORMATION ──
  @Column()
  fullName!: string

  @Column({ type: 'json', nullable: true })
  profile?: UserProfile

  @Column({ unique: true })
  email!: string

  @Column()
  passwordHash!: string

  @Column()
  @Index({ unique: true })
  phone!: string

  @Column({ nullable: true })
  dateOfBirth?: Date

  @Column({ nullable: true })
  gender?: string

  // ── ROLES & STATUS ──
  /**
   * Tập vai trò (lưu DB, đưa vào JWT, quyết định route nào dùng được). Tài khoản công khai là
   * `['tenant','landlord']`; tài khoản nội bộ chỉ `['staff']` hoặc `['admin']`. Xem `assertValidRoles`.
   */
  @Column({ type: 'json' })
  roles!: UserRoleName[]

  @Column({
    type: 'string',
    enum: UserStatus,
    default: UserStatus.INACTIVE,
  })
  status!: UserStatus

  // ── KYC & BLOCKCHAIN WALLET ──
  @Column({ type: 'string', default: 'not-started' })
  kycStatus!: 'not-started' | 'pending' | 'verified' | 'rejected'

  @Column({ type: 'string', nullable: true, default: null })
  kycRejectReason?: string | null

  @Column({ type: 'json', nullable: true, default: null })
  kycData?: unknown

  /**
   * Hồ sơ KYC nhúng (G-KYC, thay `kyc_records`). CHỈ ghi bằng `updateOne` nguyên tử
   * (`KycService`). `@AfterLoad` bỏ trường này khỏi entity vừa nạp để `save(User)` ở
   * bất kỳ đâu không bao giờ ghi đè `kyc` bằng bản sao cũ.
   */
  @Column({ type: 'json', nullable: true })
  kyc?: KycInfo

  @Column({ nullable: true })
  walletAddress!: string | null

  // ── DIGITAL SIGNATURE (CHỮ KÝ SỐ) ──
  @Column({ type: 'json', nullable: true })
  digitalSignature?: DigitalSignatureInfo

  // ── KYC & DIGITAL SIGNATURE UPDATE REQUESTS ──
  @Column({ type: 'json', nullable: true })
  kycUpdateRequest?: KycUpdateRequest

  // ── SECURITY & AUTHORIZATION ──
  @Column({ type: 'json', nullable: true })
  pin?: PinInfo

  @Column({ type: 'json', nullable: true })
  smartOTP?: SmartOtpInfo

  @Column({ type: 'json', nullable: true })
  twoFactor?: TwoFactorInfo

  // ── NOTIFICATIONS & PREFERENCES ──
  @Column({ nullable: true })
  pushToken?: string

  @Column({ type: 'json', nullable: true })
  preferences?: UserPreferences

  @Column({ type: 'json', nullable: true })
  notificationPreferences?: NotificationPreferences

  @Column({ type: 'json', nullable: true, default: null })
  rentalNeeds?: RentalNeeds | null

  @Column({ type: 'json', nullable: true, default: null })
  metadata?: Record<string, unknown>

  @Column({ default: false })
  isDeleted!: boolean

  // ── TIMESTAMPS ──
  @CreateDateColumn()
  createdAt!: Date

  @UpdateDateColumn()
  updatedAt!: Date

  @AfterLoad()
  // Tùy chọn (`?`) để literal/spread kiểu `User` không phải khai báo hook này.
  stripKyc?(): void {
    delete this.kyc
  }
}

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — Đã gom vào `User.smartOTP.devices[]` (xem DeviceBindingInfo trong
 * user.schema.ts và migration 007). Không còn đăng ký trong
 * TypeOrmModule.forFeature; giữ file làm kiểu trả về của DeviceBindingService
 * và để migration/rollback tham chiếu collection `device_bindings` cũ.
 */
export class DeviceBinding {
  _id!: ObjectId

  userId!: string

  deviceId!: string

  deviceName!: string

  publicKey!: string // Bảng mã public key (pem format) để kiểm tra chữ ký số từ thiết bị

  status!: DeviceStatus

  createdAt!: Date

  updatedAt!: Date
}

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
