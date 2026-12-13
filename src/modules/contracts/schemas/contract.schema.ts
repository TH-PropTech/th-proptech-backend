import {
  AfterLoad,
  Entity,
  ObjectIdColumn,
  ObjectId,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm'
import type {
  RentalPackageSnapshot,
  UtilityRates,
} from '../../properties/utils/rental-package.util'
import type { RentalExecutionPolicyRef } from '../../rental/utils/rental-execution-policy.util'

/** Trần số phụ lục nhúng mỗi hợp đồng (G-AMD). Vượt trần thì trả 409, không cắt dữ liệu. */
export const MAX_CONTRACT_AMENDMENTS = 100

/** Trần số yêu cầu bảo trì nhúng mỗi hợp đồng. Vượt trần thì trả 409. */
export const MAX_CONTRACT_MAINTENANCE_REQUESTS = 100
/** Số ảnh tối đa của một yêu cầu bảo trì. */
export const MAX_MAINTENANCE_REQUEST_IMAGES = 5

export type MaintenanceRequestStatus = 'pending' | 'resolved'

/** Yêu cầu bảo trì nhúng trong hợp đồng: khách thuê gửi, chủ nhà đánh dấu đã xử lý. */
export interface ContractMaintenanceRequest {
  _id: ObjectId
  description: string
  images: string[]
  status: MaintenanceRequestStatus
  resolutionNote: string | null
  createdAt: Date
  resolvedAt: Date | null
}

export type ContractSignature = {
  signerId: string
  role: 'tenant' | 'landlord'
  signedAt: Date
  contentHash: string
  biometricGrantId?: string | null
  otpSessionId?: string | null
  deviceId?: string | null
  /** `dev-test`: ký thử nghiệm (ENABLE_TEST_SIGN_BYPASS), không phải chữ ký số có chứng thư. */
  provider?: 'smartca' | 'platform-consent' | 'dev-test'
  providerTransactionId?: string | null
  certificateSerial?: string | null
  certificateSubject?: string | null
  certificateIssuer?: string | null
  signatureHash?: string | null
  signatureAlgorithm?: string | null
  signatureValueRef?: string | null
  artifactHash?: string | null
  providerStatus?: 'pending' | 'signed' | 'rejected' | null
  verifiedAt?: Date | null
}

/** Người ở kèm ngoài người thuê (người thuê là bên của hợp đồng). */
export type ContractOccupant = {
  fullName: string
  birthYear: number
  relationship: string
}

export type ContractCommercialDraft = {
  monthlyRent: number
  deposit: number
  paymentDay: number
  latePenaltyRate: number
  terminationNoticeDays: number
  durationMonths: number
  utilities?: Record<string, 'tenant' | 'landlord' | 'shared'>
  handoverNotes?: string | null
  inventoryReference?: string | null
  noticePeriodDays?: number | null
  addendaIds?: string[]
  /** Điều khoản riêng của chủ nhà; chỉ đổi qua yêu cầu chỉnh sửa hoặc phụ lục. */
  customClauses?: string | null
  /** Chỉ đổi qua phụ lục; giá trị gốc nằm ở `Contract.occupants`. */
  occupants?: ContractOccupant[]
  /** Đơn giá thỏa thuận; giá trị gốc nằm ở `Contract.utilityRates`. */
  utilityRates?: UtilityRates
}

export type ConsentedContractTerms = Pick<
  ContractCommercialDraft,
  'monthlyRent' | 'deposit' | 'durationMonths'
>

export type MoveOutReturnNotice = {
  returnedAt: Date
  note: string | null
  notifiedAt: Date
  /** Hạn chủ nhà ghi biên bản trả nhà. */
  recordDueAt: Date
  overdueRemindedAt: Date | null
}

export type ContractCommercialAuditEvent = {
  actorId: string
  revision: number
  changedFields: string[]
  beforeHash: string | null
  afterHash: string
  createdAt: Date
}

@Entity('contracts')
export class Contract {
  @ObjectIdColumn()
  _id!: ObjectId

  @Column({ unique: true })
  contractCode!: string

  // ── Thông tin tài sản ──

  @Column()
  propertyId!: string

  @Column()
  propertyTitle!: string

  /** Địa chỉ chi tiết của căn hộ */
  @Column({ nullable: true })
  propertyAddress!: string | null

  /** Diện tích sử dụng (m2) */
  @Column({ nullable: true })
  propertyArea!: number | null

  /** Hiện trạng nội thất bàn giao */
  @Column({ nullable: true })
  propertyFurniture!: string | null

  /** Giá trị tài sản/giá cho thuê tổng — dùng để tính tỷ lệ cọc theo Điều 23 LKDBDS 2023 */
  @Column()
  propertyValue!: number

  // ── Các bên tham gia (Thông tin pháp lý) ──

  @Column()
  landlordId!: string

  @Column({ nullable: true })
  landlordName!: string | null

  @Column({ nullable: true })
  landlordCccd!: string | null

  @Column({ nullable: true })
  landlordAddress!: string | null

  @Column({ nullable: true })
  landlordPhone?: string | null

  /** Ngày sinh và thông tin cấp CCCD, chốt từ eKYC đã duyệt khi khóa hợp đồng. */
  @Column({ nullable: true })
  landlordBirthDate?: string | null

  @Column({ nullable: true })
  landlordIdIssued?: string | null

  /** Giấy chứng nhận quyền sở hữu/sử dụng căn hộ, chốt cùng nội dung khi khóa hợp đồng. */
  @Column({ nullable: true })
  propertyOwnershipCertificate?: string | null

  @Column()
  tenantId!: string

  @Column({ nullable: true })
  tenantName!: string | null

  @Column({ nullable: true })
  tenantCccd!: string | null

  @Column({ nullable: true })
  tenantAddress!: string | null

  @Column({ nullable: true })
  tenantPhone?: string | null

  @Column({ nullable: true })
  tenantBirthDate?: string | null

  @Column({ nullable: true })
  tenantIdIssued?: string | null

  // ── Thời hạn hợp đồng ──

  @Column()
  startDate!: Date

  @Column()
  endDate!: Date

  @Column({ nullable: true })
  durationMonths?: number | null

  @Column({ nullable: true })
  paymentCycleMonths?: 1 | 3 | 6 | null

  /**
   * Số tháng tiền thuê tenant trả trước khi nhận nhà, chụp từ gói thuê: 0 = chỉ đặt cọc, N = trả trước N tháng,
   * bằng `durationMonths` = trả toàn bộ. Vắng mặt/null = hợp đồng cũ (kỳ thanh toán đầu thu khi nhận nhà).
   */
  @Column({ nullable: true })
  prepaidRentMonths?: number | null

  // ── Tài chính ──

  @Column()
  monthlyRent!: number

  @Column()
  deposit!: number

  @Column()
  paymentDay!: number

  /** Lãi suất phạt chậm đóng (%/năm) — validate với MAX_LATE_PAYMENT_INTEREST_RATE_YEAR */
  @Column()
  latePenaltyRate!: number

  // ── Điều khoản chấm dứt ──

  /** Số ngày báo trước khi đơn phương chấm dứt — validate với MIN_TERMINATION_NOTICE_DAYS */
  @Column()
  terminationNoticeDays!: number

  /** Điều khoản riêng của chủ nhà lấy từ gói thuê, hiển thị như phụ lục ngoài 12 điều khung. */
  @Column({ nullable: true })
  customClauses?: string | null

  /** Người ở kèm, sao chép từ hồ sơ thuê khi tạo hợp đồng; thay đổi sau ký qua phụ lục. */
  @Column({ nullable: true })
  occupants?: ContractOccupant[] | null

  /** Đơn giá điện, nước, dịch vụ chốt từ gói thuê khi tạo hợp đồng. */
  @Column({ nullable: true })
  utilityRates?: UtilityRates | null

  // ── Trạng thái ký kết ──

  @Column({ type: 'string', default: 'draft' })
  status?:
    | 'draft'
    | 'deposit-pending'
    | 'deposit-paid'
    | 'awaiting-signature'
    | 'fully-signed-pending-deposit'
    | 'active'
    | 'terminated'
    | 'cancelled'
    | 'completed'

  @Column({ nullable: true })
  legacyFlow?: boolean | null

  @Column({ default: false })
  signedByTenant!: boolean

  @Column({ default: false })
  signedByLandlord!: boolean

  // ── Blockchain & Chính sách lai ──

  /** Mã băm SHA-256 nội dung hợp đồng — đẩy lên Fabric khi ký */
  @Column({ nullable: true })
  contractHash!: string | null

  /** Địa chỉ giao dịch trên Blockchain Fabric */
  @Column({ nullable: true })
  blockchainAddress!: string | null

  /**
   * Snapshot chính sách pháp luật áp dụng tại thời điểm ký.
   * Khi hợp đồng active, các giá trị này được "đóng băng" và đẩy lên blockchain,
   * đảm bảo dù policies trong MongoDB thay đổi sau này,
   * hợp đồng cũ vẫn chạy theo luật lúc ký.
   */
  @Column({ nullable: true })
  appliedPolicies!: Record<string, string> | null

  @Column({ nullable: true })
  rentalApplicationId?: string | null

  @Column({ nullable: true })
  depositAgreementId?: string | null

  @Column({ nullable: true })
  depositId?: string | null

  @Column({ nullable: true })
  depositPaidAt?: Date | null

  @Column({ nullable: true })
  activationFailure?: {
    code: string
    message: string
    at: Date
    attempts: number
  } | null

  @Column({ nullable: true })
  depositTxHash?: string | null

  @Column({ nullable: true })
  depositHash?: string | null

  @Column({ nullable: true })
  ledgerStatus?: string | null

  @Column({ nullable: true })
  ledgerNetworkMode?: string | null

  @Column({ nullable: true })
  ledgerRecordedAt?: Date | null

  @Column({ nullable: true })
  depositAgreementCode?: string | null

  @Column({ nullable: true })
  terminatedAt?: Date | null

  /** Hợp đồng kết thúc bình thường (đã trả nhà và hoàn cọc xong), khác với chấm dứt trước hạn. */
  @Column({ nullable: true })
  completedAt?: Date | null

  @Column({ nullable: true })
  terminationReason?: string | null

  @Column({ nullable: true })
  terminationReasonCode?: string | null

  @Column({ nullable: true })
  terminationIdempotencyKey?: string | null

  @Column({ nullable: true })
  terminatedBy?: string | null

  @Column({ nullable: true })
  terminationTxHash?: string | null

  @Column({ nullable: true })
  terminationRequestId?: string | null

  @Column({ nullable: true })
  terminationEffectiveAt?: Date | null

  /** Khách báo đã trả nhà khi chủ nhà chưa ghi biên bản; không tự mở lại căn. */
  @Column({ type: 'json', nullable: true })
  moveOutReturnNotice?: MoveOutReturnNotice | null

  @Column({ nullable: true })
  packageSnapshot?: RentalPackageSnapshot | null

  @Column({ nullable: true })
  executionPolicySnapshot?: RentalExecutionPolicyRef | null

  @Column({ nullable: true })
  applicationReviewHash?: string | null

  @Column({ nullable: true })
  termsRef?: {
    key: string
    version: number
    contentHash: string
    schemaVersion?: number
    legalProfile?: string
  } | null

  @Column({ nullable: true })
  contractTemplateRef?: {
    key: string
    version: number
    contentHash: string
    schemaVersion?: number
    legalProfile?: string
    /** Chụp từ mẫu lúc tạo hợp đồng; xem `releasesOnMoveOutRecorded`. */
    moveOutReleaseOnRecord?: boolean
  } | null

  @Column({ nullable: true })
  flowProfileRef?: {
    profileId: string
    version: number
    hash: string
  } | null

  @Column({ nullable: true })
  configStatus?: 'CURRENT' | 'CONFIG_OUTDATED' | null

  @Column({ nullable: true })
  contentRevision?: number | null

  @Column({ nullable: true })
  editorContent?: Record<string, unknown> | null

  @Column({ nullable: true })
  commercialDraft?: ContractCommercialDraft | null

  @Column({ default: 0 })
  commercialRevision?: number

  @Column('json', { nullable: true })
  commercialAudit?: ContractCommercialAuditEvent[] | null

  /** Giá, cọc, kỳ hạn đã được khách đồng ý qua yêu cầu chỉnh sửa; vắng mặt = giá trị trong packageSnapshot. */
  @Column('json', { nullable: true })
  consentedTerms?: ConsentedContractTerms | null

  /** Server-owned current terms projection; the immutable base fields remain unchanged. */
  @Column('json', { nullable: true })
  effectiveCommercial?: ContractCommercialDraft | null

  @Column({ nullable: true })
  effectiveCommercialRevision?: number | null

  @Column('json', { nullable: true })
  feeSnapshot?: {
    scheduleId: string
    version: number
    contentHash: string
    quote: Array<{
      feeKind: 'LANDLORD_COMMISSION' | 'TENANT_SERVICE'
      payerRole: 'tenant' | 'landlord'
      amountBeforeVat: number
      vatAmount: number
      amount: number
    }>
  } | null

  @Column({ nullable: true })
  settlementId?: string | null

  /** PROP-399 D2: snapshot của cấu hình/pháp lý đã quản trị hợp đồng này khi kích hoạt. Bất biến sau khi gán. */
  @Column({ nullable: true })
  governanceSnapshotRef?: {
    snapshotId: string
    version: number
    manifestHash: string
  } | null

  @Column({ nullable: true })
  governingAmendmentId?: string | null

  @Column({ nullable: true })
  contentLockedHash?: string | null

  @Column({ nullable: true })
  contentLockedAt?: Date | null

  @Column({ nullable: true })
  hashSchemaVersion?: number | null

  @Column('json', { nullable: true })
  layoutProfileRef?: {
    profileKey: string
    version: number
    contentHash: string
    supplementaryClauses?: Array<{
      id: string
      title: string
      content: string
      enabled: boolean
    }>
  } | null

  @Column({ nullable: true })
  artifactRef?: {
    artifactId: string
    revision: number
    templateKey: string
    templateVersion: number
    hashSchemaVersion: number
    artifactHash: string
    canonicalContentHash?: string | null
    rendererVersion?: string | null
    sourceSchemaVersion?: number | null
    byteLength?: number | null
    amendmentId?: string | null
    contentType: 'application/pdf'
    lockedAt: Date
  } | null

  @Column({ nullable: true })
  activationKey?: string | null

  @Column({ nullable: true })
  tenantSignature?: ContractSignature | null

  @Column({ nullable: true })
  landlordSignature?: ContractSignature | null

  @Column({ type: 'string', default: 'POC_ECONSENT' })
  executionMethod?:
    | 'WET_INK'
    | 'QUALIFIED_DIGITAL_SIGNATURE'
    | 'SMARTCA'
    | 'POC_ECONSENT'

  @Column({ type: 'string', default: 'not-requested' })
  notarizationStatus?:
    | 'not-requested'
    | 'pending'
    | 'notarized'
    | 'authenticated'
    | 'rejected'

  /**
   * Phụ lục nhúng (G-AMD), ghi bằng `updateOne` nguyên tử (`$push` có trần,
   * `$set` vị trí `amendments.$`). KHÔNG đọc/ghi qua entity này: `stripAmendments`
   * bỏ mảng khỏi entity vừa nạp để `save(contract)` không bao giờ đè mảng.
   * Đọc qua `ContractAmendmentStore`.
   */
  @Column('array', { nullable: true })
  amendments?: EmbeddedContractAmendment[]

  /**
   * Yêu cầu bảo trì nhúng. Chỉ ghi bằng `updateOne` (`$push` có trần, `$set` vị trí)
   * trong `ContractMaintenanceService`; `stripMaintenanceRequests` bỏ mảng khỏi entity
   * vừa nạp để `save(contract)` không đè mảng.
   */
  @Column('array', { nullable: true })
  maintenanceRequests?: ContractMaintenanceRequest[]

  // ── Timestamps ──

  @CreateDateColumn()
  createdAt!: Date

  @UpdateDateColumn()
  updatedAt!: Date

  @AfterLoad()
  // Tùy chọn (`?`) để literal/spread kiểu `Contract` không phải khai báo hook này.
  stripAmendments?(): void {
    delete this.amendments
  }

  @AfterLoad()
  stripMaintenanceRequests?(): void {
    delete this.maintenanceRequests
  }
}

export type ContractAmendmentStatus =
  | 'draft'
  | 'in-review'
  | 'locked'
  | 'pending-signature'
  | 'effective'
  | 'rejected'
  | 'cancelled'
  | 'superseded'

export type ContractAmendmentChange = {
  field: keyof ContractCommercialDraft
  before: unknown
  after: unknown
}

/**
 * Phần tử phụ lục nhúng trong `Contract.amendments[]` (G-AMD): như `ContractAmendment`
 * nhưng không có `contractId` (hợp đồng cha mang khóa). `_id` được giữ nguyên.
 */
export type EmbeddedContractAmendment = Omit<ContractAmendment, 'contractId'>

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-AMD: phụ lục đã nhúng vào `Contract.amendments[]`. Entity này không
 * còn được nạp (bỏ khỏi `forFeature`) và không còn ghi; giữ lại để đọc kiểu và để
 * migration `027-contract-amendments-embed` đọc collection cũ `contract_amendments`.
 * Không dùng cho truy vấn mới: dùng `ContractAmendmentStore`.
 */
export class ContractAmendment {
  _id!: ObjectId

  contractId!: string

  sequence!: number

  status!: ContractAmendmentStatus

  revision!: number

  changes!: ContractAmendmentChange[]

  beforeSnapshot!: ContractCommercialDraft

  afterSnapshot!: ContractCommercialDraft

  effectiveFrom!: Date

  predecessorId?: string | null

  contentHash?: string | null

  artifactHash?: string | null

  artifactId?: string | null

  artifactRef?: {
    artifactId: string
    revision: number
    artifactHash: string
    canonicalContentHash: string
    rendererVersion: string
    sourceSchemaVersion: number
    byteLength: number
    contentType: 'application/pdf'
    lockedAt: Date
  } | null

  idempotencyKey?: string | null

  lockedAt?: Date | null

  projectionAppliedAt?: Date | null

  rejectedAt?: Date | null

  cancelledAt?: Date | null

  tenantSignature?: ContractSignature | null

  landlordSignature?: ContractSignature | null

  /**
   * Thay đổi hai bên đã đồng ý trong ứng dụng (vd. thêm người ở) theo điều khoản xác
   * nhận điện tử của hợp đồng: có hiệu lực không cần ký số lại.
   */
  inAppConfirmation?: {
    source: 'occupant-change-request'
    sourceId: string
    confirmedAt: Date
  } | null

  ledgerStatus?: 'not-requested' | 'pending' | 'confirmed' | 'failed'

  ledgerTxHash?: string | null

  createdBy!: string

  createdAt!: Date

  updatedAt!: Date
}
