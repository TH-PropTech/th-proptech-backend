import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository, FindOptionsWhere } from 'typeorm'
import { ObjectId } from 'mongodb'
import { Booking } from '../schemas/booking.schema'
import { Apartment } from '../../properties/schemas/apartment.schema'
import { User } from '../../users/schemas/user.schema'
import { NotificationsService } from '../../notifications/services/notifications.service'
import { RecommendationSignalService } from '../../properties/recommendations/services/recommendation-signal.service'
import { CreateBookingDto } from '../dto/create-booking.dto'
import {
  type ListingClosedReason,
  listingClosedReason,
} from '../../properties/utils/listing-availability'
import {
  FULL_NAME_MIN_LENGTH,
  VN_PHONE_REGEX,
  normalizePhone,
  vnPhoneVariants,
} from '../../users/dto/update-user-profile.dto'

/** Lịch còn hiệu lực: tính vào trùng lịch của cùng một khách. */
const ACTIVE_BOOKING_STATUSES: Booking['status'][] = ['pending', 'confirmed']
/** Hai lịch của cùng một khách phải cách nhau ít nhất khoảng này (di chuyển giữa hai căn). */
const SAME_PERSON_GAP_MS = 60 * 60 * 1000
const LISTING_CLOSED_MESSAGES: Record<ListingClosedReason, string> = {
  rented: 'Căn hộ này đã có người thuê, không nhận lịch xem.',
  'deposit-paid': 'Căn hộ này đã có khách đặt cọc, không nhận lịch xem mới.',
  reserved:
    'Căn hộ này đang được giữ chỗ cho một hồ sơ thuê đã duyệt, tạm không nhận lịch xem.',
  expired: 'Tin đăng căn hộ này đã hết hạn, không nhận lịch xem.',
  'not-listed': 'Căn hộ này hiện không mở nhận lịch xem.',
}
/** Việt Nam dùng UTC+7 quanh năm (không có giờ mùa hè). */
const VN_UTC_OFFSET_MS = 7 * 60 * 60 * 1000

/** Hiển thị giờ hẹn theo giờ Việt Nam, bất kể máy chủ chạy múi giờ nào. */
export function formatVisitAt(date: Date): string {
  return new Date(date).toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

export interface BookingStatusCounts {
  pending: number
  confirmed: number
  rejected: number
  cancelled: number
  completed: number
}

export interface BookingListResult {
  items: (Booking & {
    landlordName?: string | null
    landlordPhone?: string | null
    tenantEmail?: string
  })[]
  total: number
  page: number
  limit: number
  totalPages: number
  statusCounts?: BookingStatusCounts
}

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name)

  constructor(
    @InjectRepository(Booking)
    private readonly bookingRepository: Repository<Booking>,
    @InjectRepository(Apartment)
    private readonly apartmentRepository: Repository<Apartment>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly notificationsService: NotificationsService,
    private readonly recommendationSignals: RecommendationSignalService
  ) {}

  /**
   * Phân tích chuỗi ngày tháng hẹn xem nhà (hỗ trợ ISO 8601, DD/MM/YYYY HH:mm, DD-MM-YYYY).
   * Chuỗi không ghi múi giờ được hiểu là giờ Việt Nam (UTC+7), không phụ thuộc múi giờ máy chủ.
   * Trả `null` khi chuỗi rỗng hoặc không phân tích được, để nơi gọi báo lỗi thay vì đoán.
   */
  public parseVisitAt(visitAtStr: string): Date | null {
    if (!visitAtStr) return null
    const trimmed = visitAtStr.trim()
    // Pattern 1: DD/MM/YYYY HH:mm or DD-MM-YYYY HH:mm:ss
    const dmyMatch = trimmed.match(
      /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
    )
    if (dmyMatch) {
      const day = Number(dmyMatch[1])
      const month = Number(dmyMatch[2]) - 1
      const year = Number(dmyMatch[3])
      const hour = dmyMatch[4] ? Number(dmyMatch[4]) : 9
      const minute = dmyMatch[5] ? Number(dmyMatch[5]) : 0
      const second = dmyMatch[6] ? Number(dmyMatch[6]) : 0
      if (hour > 23 || minute > 59 || second > 59) return null
      const date = new Date(
        Date.UTC(year, month, day, hour, minute, second) - VN_UTC_OFFSET_MS
      )
      // Chặn ngày tràn như 31/02 (Date tự cuộn sang tháng sau)
      const vnDate = new Date(date.getTime() + VN_UTC_OFFSET_MS)
      if (vnDate.getUTCMonth() !== month || vnDate.getUTCDate() !== day) {
        return null
      }
      return date
    }

    // Pattern 2: ISO 8601. Không có `Z`/`±hh:mm` thì gắn +07:00.
    const isoMatch = trimmed.match(
      /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/
    )
    if (!isoMatch) return null
    const [, y, m, d, hh, mm, zone] = isoMatch
    // V8 tự cuộn ngày không tồn tại (2027-02-31 thành 03/03) nên phải tự kiểm tra
    const calendarDay = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)))
    if (
      calendarDay.getUTCMonth() !== Number(m) - 1 ||
      calendarDay.getUTCDate() !== Number(d) ||
      Number(hh ?? 0) > 23 ||
      Number(mm ?? 0) > 59
    ) {
      return null
    }
    const withZone = !hh
      ? `${trimmed}T09:00:00+07:00`
      : zone
        ? trimmed
        : `${trimmed}+07:00`
    const parsed = new Date(withZone)
    return isNaN(parsed.getTime()) ? null : parsed
  }

  /**
   * Chặn trùng lịch của cùng một khách (nhiều khách khác nhau vẫn được xem chung một khung giờ):
   * - đã có lịch sắp tới cho chính căn hộ này;
   * - đã có lịch sắp tới ở căn hộ khác cách dưới 60 phút (một người không thể ở hai nơi).
   * Chỉ xét lịch còn hiệu lực và chưa tới giờ: lịch cũ đã qua giờ mà chủ nhà chưa xử lý
   * không được chặn khách đặt lại. Khách vãng lai được nhận diện theo số điện thoại.
   */
  private async assertNoScheduleClash(
    apartmentId: string,
    visitAt: Date,
    tenantId: string | null,
    tenantPhone: string | null
  ): Promise<void> {
    const owner = tenantId
      ? { tenantId }
      : {
          tenantId: 'anonymous',
          tenantPhone: { $in: vnPhoneVariants(tenantPhone ?? '') },
        }
    const upcoming = await this.bookingRepository.find({
      where: {
        ...owner,
        status: { $in: ACTIVE_BOOKING_STATUSES },
        visitAt: { $gt: new Date() },
      } as unknown as FindOptionsWhere<Booking>,
    })

    const sameApartment = upcoming.find(b => b.apartmentId === apartmentId)
    if (sameApartment) {
      const state =
        sameApartment.status === 'confirmed'
          ? 'đã được chủ nhà xác nhận'
          : 'đang chờ chủ nhà xác nhận'
      throw new ConflictException(
        `Bạn đã có lịch xem căn hộ này lúc ${formatVisitAt(sameApartment.visitAt)} (${state}). Vui lòng hủy lịch cũ trước khi đặt lịch mới.`
      )
    }

    const clash = upcoming.find(
      b =>
        Math.abs(new Date(b.visitAt).getTime() - visitAt.getTime()) <
        SAME_PERSON_GAP_MS
    )
    if (clash) {
      throw new ConflictException(
        `Bạn đã có lịch xem căn hộ "${clash.apartmentTitle}" lúc ${formatVisitAt(clash.visitAt)}. Hai lịch xem cần cách nhau ít nhất 60 phút, vui lòng chọn giờ khác.`
      )
    }
  }

  /**
   * Tenant tạo yêu cầu đặt lịch xem nhà.
   * Tự động resolve landlordId từ apartment.
   */
  async create(
    tenantId: string | null,
    dto: CreateBookingDto
  ): Promise<Booking> {
    this.logger.log(
      `Tenant ${tenantId ?? 'anonymous'} creating booking for apartment ${dto.apartmentId}`
    )

    // Lấy thông tin căn hộ để resolve landlordId
    let apartment: Apartment | null = null
    if (ObjectId.isValid(dto.apartmentId)) {
      apartment = await this.apartmentRepository.findOne({
        where: { _id: new ObjectId(dto.apartmentId) },
      })
    }
    if (!apartment) {
      const allApartments = await this.apartmentRepository.find()
      apartment =
        allApartments.find(
          a =>
            a.title.toLowerCase().includes(dto.apartmentId.toLowerCase()) ||
            dto.apartmentId.toLowerCase().includes(a.title.toLowerCase())
        ) ?? null
    }

    if (!apartment) {
      throw new NotFoundException(`Không tìm thấy căn hộ: ${dto.apartmentId}`)
    }

    if (!apartment.landlordId) {
      throw new BadRequestException(
        'Căn hộ này chưa có chủ nhà, không thể đặt lịch'
      )
    }

    // Không cho chủ nhà tự đặt lịch xem căn hộ của mình
    if (tenantId && apartment.landlordId === tenantId) {
      throw new BadRequestException(
        'Bạn không thể đặt lịch xem căn hộ của chính mình'
      )
    }

    // Cùng điều kiện với nộp hồ sơ thuê: còn trống, chưa hết hạn, chưa ai giữ chỗ
    const closedReason = listingClosedReason(apartment)
    if (closedReason) {
      throw new ConflictException(LISTING_CLOSED_MESSAGES[closedReason])
    }

    // Lấy thông tin tenant để snapshot
    let tenantName: string | null = dto.tenantName || null
    let tenantPhone: string | null = dto.tenantPhone || null

    if (tenantId) {
      try {
        const tenant = await this.userRepository.findOne({
          where: { _id: new ObjectId(tenantId) },
        })
        if (tenant) {
          tenantName = tenant.fullName ?? tenantName
          tenantPhone = tenant.phone ?? tenantPhone
        }
      } catch {
        this.logger.warn(`Could not fetch tenant info for ${tenantId}`)
      }
    }

    // Kiểm tra cả ở service vì trợ lý AI gọi thẳng hàm này, không qua DTO
    if (!tenantId) {
      tenantName = tenantName?.trim() || null
      tenantPhone = tenantPhone ? (normalizePhone(tenantPhone) as string) : null
      if (!tenantName || tenantName.length < FULL_NAME_MIN_LENGTH) {
        throw new BadRequestException(
          'Vui lòng nhập họ tên (ít nhất 2 ký tự) để đặt lịch xem'
        )
      }
      if (!tenantPhone || !VN_PHONE_REGEX.test(tenantPhone)) {
        throw new BadRequestException(
          'Vui lòng nhập số điện thoại Việt Nam hợp lệ để đặt lịch xem'
        )
      }
    }

    const visitDate = this.parseVisitAt(dto.visitAt)
    if (!visitDate) {
      throw new BadRequestException('Thời điểm hẹn xem không hợp lệ')
    }
    if (visitDate.getTime() <= Date.now()) {
      throw new BadRequestException(
        'Thời điểm hẹn xem đã qua. Vui lòng chọn thời điểm trong tương lai.'
      )
    }

    const apartmentId = String(apartment._id)
    await this.assertNoScheduleClash(
      apartmentId,
      visitDate,
      tenantId,
      tenantPhone
    )

    const booking = this.bookingRepository.create({
      apartmentId,
      apartmentTitle: apartment.title,
      landlordId: apartment.landlordId,
      tenantId: tenantId || 'anonymous',
      tenantName,
      tenantPhone,
      visitAt: visitDate,
      method: dto.method,
      note: dto.note ?? null,
      status: 'pending',
      rejectedReason: null,
      consultantId: null,
    })

    const saved = await this.bookingRepository.save(booking)
    this.logger.log(
      `Booking created: ${String(saved._id)} for apartment ${dto.apartmentId}`
    )
    // Tín hiệu ngầm cho gợi ý căn hộ; không chặn luồng chính
    if (tenantId) {
      void this.recommendationSignals.record(tenantId, apartmentId, 'booking')
    }

    // Gửi thông báo đến chủ nhà
    try {
      const phoneInfo = tenantPhone ? ` (SĐT: ${tenantPhone})` : ''
      await this.notificationsService.createNotification(
        apartment.landlordId,
        'Yêu cầu đặt lịch hẹn mới',
        `Khách thuê ${tenantName ?? 'Ẩn danh'}${phoneInfo} muốn đặt lịch xem căn hộ "${apartment.title}" vào lúc ${formatVisitAt(visitDate)}.`,
        'BOOKING',
        { bookingId: String(saved._id), apartmentId }
      )
    } catch (err) {
      this.logger.warn(`Không thể gửi thông báo đặt lịch cho chủ nhà:`, err)
    }

    return saved
  }

  /**
   * Chủ nhà xác nhận hoặc từ chối lịch hẹn.
   */
  /**
   * Lịch gửi từ trước có thể đã quá giờ hẹn, hoặc căn hộ đã có người giữ chỗ/thuê
   * trong lúc lịch còn chờ. Khi đó chủ nhà chỉ được từ chối, không được xác nhận.
   */
  private async assertConfirmable(booking: Booking): Promise<void> {
    if (new Date(booking.visitAt).getTime() <= Date.now()) {
      throw new BadRequestException(
        'Lịch hẹn này đã quá giờ hẹn, không thể xác nhận. Vui lòng từ chối để khách đặt lịch khác.'
      )
    }
    if (!ObjectId.isValid(booking.apartmentId)) return
    const apartment = await this.apartmentRepository.findOne({
      where: { _id: new ObjectId(booking.apartmentId) },
    })
    const closedReason = apartment ? listingClosedReason(apartment) : null
    if (closedReason) {
      throw new ConflictException(
        `${LISTING_CLOSED_MESSAGES[closedReason]} Vui lòng từ chối lịch hẹn này.`
      )
    }
  }

  async updateStatus(
    bookingId: string,
    landlordId: string,
    status: 'confirmed' | 'rejected' | 'completed',
    rejectedReason?: string
  ): Promise<Booking> {
    this.logger.log(
      `Landlord ${landlordId} updating booking ${bookingId} to ${status}`
    )

    if (status === 'rejected' && !rejectedReason) {
      throw new BadRequestException('Vui lòng nhập lý do khi từ chối lịch hẹn')
    }

    const booking = await this.findOneById(bookingId)

    // Chỉ chủ nhà của căn hộ mới được duyệt/từ chối/hoàn thành
    if (booking.landlordId !== landlordId) {
      throw new ForbiddenException(
        'Bạn không có quyền duyệt lịch hẹn cho căn hộ này'
      )
    }

    if (status === 'completed') {
      if (booking.status !== 'confirmed') {
        throw new BadRequestException(
          'Chỉ có thể hoàn thành lịch hẹn đã được xác nhận trước đó'
        )
      }
    } else {
      if (booking.status !== 'pending') {
        throw new BadRequestException(
          `Lịch hẹn đã ở trạng thái "${booking.status}", không thể thay đổi`
        )
      }
    }

    if (status === 'confirmed') {
      await this.assertConfirmable(booking)
    }

    booking.status = status
    booking.rejectedReason =
      status === 'rejected' ? (rejectedReason ?? null) : null

    const saved = await this.bookingRepository.save(booking)

    // Cập nhật trạng thái thông báo của chủ nhà
    try {
      await this.notificationsService.updateBookingNotificationStatus(
        bookingId,
        status
      )
    } catch (err) {
      this.logger.warn(
        `Không thể cập nhật trạng thái thông báo cho chủ nhà:`,
        err
      )
    }

    // Gửi thông báo đến khách thuê
    try {
      const title =
        status === 'confirmed'
          ? 'Lịch hẹn xem nhà được xác nhận'
          : status === 'rejected'
            ? 'Lịch hẹn xem nhà bị từ chối'
            : 'Lịch hẹn xem nhà hoàn tất'
      const body =
        status === 'confirmed'
          ? `Chủ nhà đã đồng ý lịch hẹn xem căn hộ "${booking.apartmentTitle}" vào lúc ${formatVisitAt(booking.visitAt)}.`
          : status === 'rejected'
            ? `Chủ nhà đã từ chối lịch hẹn xem căn hộ "${booking.apartmentTitle}". Lý do: ${rejectedReason}`
            : `Lịch hẹn xem căn hộ "${booking.apartmentTitle}" của bạn đã hoàn tất.`
      await this.notificationsService.createNotification(
        booking.tenantId,
        title,
        body,
        'BOOKING',
        { bookingId: String(booking._id), status, rejectedReason }
      )
    } catch (err) {
      this.logger.warn(
        `Không thể gửi thông báo cập nhật lịch hẹn cho khách thuê:`,
        err
      )
    }

    return saved
  }

  /**
   * Khách hủy lịch hẹn (chỉ khi đang pending hoặc confirmed).
   */
  async cancel(bookingId: string, tenantId: string): Promise<Booking> {
    this.logger.log(`Tenant ${tenantId} cancelling booking ${bookingId}`)

    const booking = await this.findOneById(bookingId)

    if (booking.tenantId !== tenantId) {
      throw new ForbiddenException('Bạn không có quyền hủy lịch hẹn này')
    }

    if (booking.status !== 'pending' && booking.status !== 'confirmed') {
      throw new BadRequestException(
        `Không thể hủy lịch hẹn ở trạng thái "${booking.status}"`
      )
    }

    booking.status = 'cancelled'
    const saved = await this.bookingRepository.save(booking)

    // Cập nhật trạng thái thông báo
    try {
      await this.notificationsService.updateBookingNotificationStatus(
        bookingId,
        'cancelled'
      )
    } catch (err) {
      this.logger.warn(
        `Không thể cập nhật trạng thái thông báo hủy lịch hẹn:`,
        err
      )
    }

    // Gửi thông báo đến chủ nhà
    try {
      await this.notificationsService.createNotification(
        booking.landlordId,
        'Lịch hẹn xem nhà bị hủy',
        `Khách thuê ${booking.tenantName ?? 'Ẩn danh'} đã hủy lịch hẹn xem căn hộ "${booking.apartmentTitle}" vào lúc ${formatVisitAt(booking.visitAt)}.`,
        'BOOKING',
        { bookingId: String(booking._id), status: 'cancelled' }
      )
    } catch (err) {
      this.logger.warn(`Không thể gửi thông báo hủy lịch hẹn cho chủ nhà:`, err)
    }

    return saved
  }

  private async computeStatusCounts(
    baseWhere: Record<string, unknown>
  ): Promise<BookingStatusCounts> {
    const [pending, confirmed, rejected, cancelled, completed] =
      await Promise.all([
        this.bookingRepository.countBy({
          ...baseWhere,
          status: 'pending',
        }),
        this.bookingRepository.countBy({
          ...baseWhere,
          status: 'confirmed',
        }),
        this.bookingRepository.countBy({
          ...baseWhere,
          status: 'rejected',
        }),
        this.bookingRepository.countBy({
          ...baseWhere,
          status: 'cancelled',
        }),
        this.bookingRepository.countBy({
          ...baseWhere,
          status: 'completed',
        }),
      ])

    return {
      pending: pending ?? 0,
      confirmed: confirmed ?? 0,
      rejected: rejected ?? 0,
      cancelled: cancelled ?? 0,
      completed: completed ?? 0,
    }
  }

  private isValidObjectId(id: string): boolean {
    return Boolean(id && /^[a-f\d]{24}$/i.test(id))
  }

  /**
   * Lấy danh sách booking của Landlord (các yêu cầu xem nhà gửi đến chủ nhà).
   */
  async findByLandlord(
    landlordId: string,
    query: {
      status?: string | undefined
      apartmentId?: string | undefined
      page: number
      limit: number
    }
  ): Promise<BookingListResult> {
    this.logger.log(
      `Fetching bookings for landlord ${landlordId}, status=${query.status ?? 'all'}`
    )

    const where: Record<string, unknown> = { landlordId }
    if (query.status) where.status = query.status
    if (query.apartmentId) where.apartmentId = query.apartmentId

    const countBase: Record<string, unknown> = { landlordId }
    if (query.apartmentId) countBase.apartmentId = query.apartmentId

    const [allRecords, statusCounts] = await Promise.all([
      this.bookingRepository.find({
        where: where as FindOptionsWhere<Booking>,
        order: { createdAt: 'DESC' },
      }),
      this.computeStatusCounts(countBase),
    ])

    const total = allRecords.length
    const totalPages = Math.ceil(total / query.limit)
    const skip = (query.page - 1) * query.limit
    const items = allRecords.slice(skip, skip + query.limit)

    return {
      items,
      total,
      page: query.page,
      limit: query.limit,
      totalPages,
      statusCounts,
    }
  }

  /**
   * Lấy danh sách booking của Tenant (các lịch hẹn khách đã gửi).
   */
  async findByTenant(
    tenantId: string,
    query: { status?: string | undefined; page: number; limit: number }
  ): Promise<BookingListResult> {
    this.logger.log(
      `Fetching bookings for tenant ${tenantId}, status=${query.status ?? 'all'}`
    )

    const where: Record<string, unknown> = { tenantId }
    if (query.status) where.status = query.status

    const [allRecords, statusCounts] = await Promise.all([
      this.bookingRepository.find({
        where: where as FindOptionsWhere<Booking>,
        order: { createdAt: 'DESC' },
      }),
      this.computeStatusCounts({ tenantId }),
    ])

    const total = allRecords.length
    const totalPages = Math.ceil(total / query.limit)
    const skip = (query.page - 1) * query.limit
    const pageItems = allRecords.slice(skip, skip + query.limit)

    const landlordIds = [
      ...new Set(
        pageItems.map(r => r.landlordId).filter(id => this.isValidObjectId(id))
      ),
    ]
    const landlords =
      landlordIds.length > 0
        ? await this.userRepository.find({
            where: {
              _id: { $in: landlordIds.map(id => new ObjectId(id)) },
            } as unknown as FindOptionsWhere<User>,
          })
        : []
    const landlordMap = new Map(landlords.map(u => [u._id.toString(), u]))

    const items = pageItems.map(record => {
      const landlord = landlordMap.get(record.landlordId)
      if (!landlord) return record
      return {
        ...record,
        landlordName: landlord.fullName ?? null,
        landlordPhone: landlord.phone ?? null,
      }
    })

    return {
      items,
      total,
      page: query.page,
      limit: query.limit,
      totalPages,
      statusCounts,
    }
  }

  /**
   * Staff xem toàn bộ booking — giám sát, phân trang tại database layer.
   */
  async findAll(query: {
    status?: string | undefined
    apartmentId?: string | undefined
    page: number
    limit: number
  }): Promise<BookingListResult> {
    this.logger.log(
      `Staff fetching all bookings, status=${query.status ?? 'all'}, page=${query.page}, limit=${query.limit}`
    )

    const where: Record<string, unknown> = {}
    if (query.status) where.status = query.status
    if (query.apartmentId) where.apartmentId = query.apartmentId

    const skip = (query.page - 1) * query.limit
    const take = query.limit

    const [
      items,
      total,
      pendingCount,
      confirmedCount,
      rejectedCount,
      cancelledCount,
      completedCount,
    ] = await Promise.all([
      this.bookingRepository.find({
        where: where as FindOptionsWhere<Booking>,
        order: { createdAt: 'DESC' },
        skip,
        take,
      }),
      this.bookingRepository.countBy(where as FindOptionsWhere<Booking>),
      this.bookingRepository.countBy({ status: 'pending' }),
      this.bookingRepository.countBy({ status: 'confirmed' }),
      this.bookingRepository.countBy({ status: 'rejected' }),
      this.bookingRepository.countBy({ status: 'cancelled' }),
      this.bookingRepository.countBy({ status: 'completed' }),
    ])

    // Lấy thông tin user (landlord + tenant) chỉ cho các items của trang hiện tại
    const isValidObjectId = (id: string): boolean => {
      try {
        return Boolean(id && /^[a-f\d]{24}$/i.test(id))
      } catch {
        return false
      }
    }

    const userIds = [
      ...items.map(r => r.landlordId),
      ...items.map(r => r.tenantId),
    ].filter(id => Boolean(id) && isValidObjectId(id))

    const users =
      userIds.length > 0
        ? await this.userRepository.find({
            where: {
              _id: { $in: userIds.map(id => new ObjectId(id)) },
            } as unknown as FindOptionsWhere<User>,
          })
        : []
    const userMap = new Map(users.map(u => [u._id.toString(), u]))

    const enrichedRecords = items.map(record => {
      const landlord = userMap.get(record.landlordId)
      const tenant = userMap.get(record.tenantId)
      return {
        ...record,
        landlordName: landlord ? landlord.fullName : 'Chủ nhà TH PropTech',
        landlordPhone: landlord ? landlord.phone : 'Chưa cập nhật',
        tenantName:
          record.tenantName ||
          (tenant ? tenant.fullName : 'Khách thuê TH PropTech'),
        tenantPhone:
          record.tenantPhone || (tenant ? tenant.phone : 'Chưa cập nhật'),
        tenantEmail: tenant ? tenant.email : 'N/A',
      }
    })

    const totalPages = Math.ceil(total / query.limit)
    const statusCounts: BookingStatusCounts = {
      pending: pendingCount,
      confirmed: confirmedCount,
      rejected: rejectedCount,
      cancelled: cancelledCount,
      completed: completedCount,
    }

    return {
      items: enrichedRecords,
      total,
      page: query.page,
      limit: query.limit,
      totalPages,
      statusCounts,
    }
  }

  /**
   * Lấy chi tiết 1 booking theo ID.
   * Chống IDOR: Chỉ trả về booking nếu người gọi có role staff/admin,
   * hoặc là tenantId/landlordId của booking đó.
   * Ngược lại trả về NotFoundException (404) để không làm lộ sự tồn tại của ID.
   */
  async findOneById(
    id: string,
    currentUser?: { userId?: string | undefined; roles?: string[] | undefined }
  ): Promise<Booking> {
    try {
      const booking = await this.bookingRepository.findOne({
        where: { _id: new ObjectId(id) },
      })
      if (!booking) {
        throw new NotFoundException(`Không tìm thấy lịch hẹn: ${id}`)
      }

      if (currentUser) {
        const isStaffOrAdmin = currentUser.roles?.some(role =>
          ['staff', 'admin'].includes(role)
        )
        const isOwner = Boolean(
          currentUser.userId &&
          (booking.tenantId === currentUser.userId ||
            booking.landlordId === currentUser.userId)
        )

        if (!isStaffOrAdmin && !isOwner) {
          throw new NotFoundException(`Không tìm thấy lịch hẹn: ${id}`)
        }
      }

      return booking
    } catch (error) {
      if (error instanceof NotFoundException) throw error
      throw new NotFoundException(`ID lịch hẹn không hợp lệ: ${id}`)
    }
  }
}
