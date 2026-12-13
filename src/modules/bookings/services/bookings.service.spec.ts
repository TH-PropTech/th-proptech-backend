import { Test, TestingModule } from '@nestjs/testing'
import { getRepositoryToken } from '@nestjs/typeorm'
import { NotFoundException, BadRequestException } from '@nestjs/common'
import { validate } from 'class-validator'
import { plainToInstance } from 'class-transformer'
import { ObjectId } from 'mongodb'
import { BookingsService } from './bookings.service'
import { Booking } from '../schemas/booking.schema'
import { Apartment } from '../../properties/schemas/apartment.schema'
import { User } from '../../users/schemas/user.schema'
import { NotificationsService } from '../../notifications/services/notifications.service'
import { RecommendationSignalService } from '../../properties/recommendations/services/recommendation-signal.service'
import { BookingQueryDto } from '../dto/booking-query.dto'
import { CreateBookingDto } from '../dto/create-booking.dto'

describe('BookingsService', () => {
  let service: BookingsService

  const mockBookingRepository = {
    create: jest.fn((dto: Partial<Booking>): Booking => dto as Booking),
    save: jest.fn(
      (booking: Booking): Promise<Booking> =>
        Promise.resolve({
          ...booking,
          _id: new ObjectId(),
        })
    ),
    find: jest.fn(),
    findOne: jest.fn(),
    countBy: jest.fn(),
  }
  const bookingRepo = mockBookingRepository

  const mockApartmentRepository = {
    findOne: jest.fn(),
    find: jest.fn(),
  }
  const apartmentRepo = mockApartmentRepository

  const mockUserRepository = {
    findOne: jest.fn(),
    find: jest.fn(),
  }
  const userRepo = mockUserRepository

  const mockNotificationsService = {
    createNotification: jest.fn(),
    updateBookingNotificationStatus: jest.fn(),
  }
  const notificationsService = mockNotificationsService
  const mockSignals = { record: jest.fn().mockResolvedValue(undefined) }

  const validObjectIdStr = '507f1f77bcf86cd799439011'
  const mockApartmentId = new ObjectId().toString()
  const mockLandlordId = new ObjectId().toString()
  const mockTenantId = new ObjectId().toString()
  const DAY_MS = 24 * 60 * 60 * 1000
  // 3 ngày tới, 10:00 giờ VN (03:00 UTC): luôn ở tương lai và trong khung giờ xem 07:00-21:00
  const FUTURE_VISIT_AT = ((): string => {
    const d = new Date(Date.now() + 3 * DAY_MS)
    d.setUTCHours(3, 0, 0, 0)
    return d.toISOString()
  })()

  const mockApartment: Partial<Apartment> = {
    _id: new ObjectId(mockApartmentId),
    title: 'Vinhomes Central Park 2PN #102',
    landlordId: mockLandlordId,
    status: 'available',
  }

  const mockBooking: Booking = {
    _id: new ObjectId(validObjectIdStr),
    apartmentId: 'apt-001',
    apartmentTitle: 'Căn hộ Vinhomes Central Park',
    landlordId: 'landlord-123',
    tenantId: 'tenant-456',
    tenantName: 'Nguyễn Văn A',
    tenantPhone: '0901234567',
    visitAt: new Date(FUTURE_VISIT_AT),
    method: 'onsite',
    note: 'Cần xem kỹ ban công',
    status: 'pending',
    rejectedReason: null,
    consultantId: null,
    createdAt: new Date('2026-09-19T08:00:00.000Z'),
    updatedAt: new Date('2026-09-19T08:00:00.000Z'),
  }

  beforeEach(async () => {
    jest.clearAllMocks()

    bookingRepo.create.mockImplementation(
      (dto: Partial<Booking>): Booking => dto as Booking
    )
    bookingRepo.save.mockImplementation(
      (booking: Booking): Promise<Booking> =>
        Promise.resolve({
          ...booking,
          _id: new ObjectId(),
        })
    )

    apartmentRepo.findOne.mockResolvedValue(mockApartment)
    apartmentRepo.find.mockResolvedValue([mockApartment])
    bookingRepo.find.mockResolvedValue([])

    userRepo.findOne.mockResolvedValue({
      _id: new ObjectId(mockTenantId),
      fullName: 'Nguyễn Văn A',
      phone: '0912345678',
    })
    userRepo.find.mockResolvedValue([])

    notificationsService.createNotification.mockResolvedValue({})
    notificationsService.updateBookingNotificationStatus.mockResolvedValue({})

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BookingsService,
        {
          provide: getRepositoryToken(Booking),
          useValue: mockBookingRepository,
        },
        {
          provide: getRepositoryToken(Apartment),
          useValue: mockApartmentRepository,
        },
        {
          provide: getRepositoryToken(User),
          useValue: mockUserRepository,
        },
        {
          provide: NotificationsService,
          useValue: mockNotificationsService,
        },
        {
          provide: RecommendationSignalService,
          useValue: mockSignals,
        },
      ],
    }).compile()

    service = module.get<BookingsService>(BookingsService)
  })

  describe('create', () => {
    it('Happy path: Khách đăng nhập tạo lịch hẹn xem nhà thành công', async () => {
      const result = await service.create(mockTenantId, {
        apartmentId: mockApartmentId,
        visitAt: FUTURE_VISIT_AT,
        method: 'onsite',
        note: 'Xem phòng sáng',
      })

      expect(result).toBeDefined()
      expect(bookingRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          apartmentId: mockApartmentId,
          apartmentTitle: mockApartment.title,
          landlordId: mockLandlordId,
          tenantId: mockTenantId,
          tenantName: 'Nguyễn Văn A',
          tenantPhone: '0912345678',
          method: 'onsite',
          status: 'pending',
        })
      )
      expect(notificationsService.createNotification).toHaveBeenCalledWith(
        mockLandlordId,
        'Yêu cầu đặt lịch hẹn mới',
        expect.stringContaining('0912345678'),
        'BOOKING',
        expect.any(Object)
      )
    })

    it('ghi tín hiệu đặt lịch cho gợi ý căn hộ và không chờ nó [uc_search_apartment]', async () => {
      mockSignals.record.mockClear()
      mockSignals.record.mockReturnValueOnce(new Promise(() => undefined))
      await expect(
        service.create(mockTenantId, {
          apartmentId: mockApartmentId,
          visitAt: FUTURE_VISIT_AT,
          method: 'onsite',
        })
      ).resolves.toBeDefined()
      expect(mockSignals.record).toHaveBeenCalledWith(
        mockTenantId,
        mockApartmentId,
        'booking'
      )
    })

    it('khách vãng lai không tạo tín hiệu gợi ý', async () => {
      mockSignals.record.mockClear()
      await service.create(null, {
        apartmentId: mockApartmentId,
        visitAt: FUTURE_VISIT_AT,
        method: 'video',
        tenantName: 'Khách Vãng Lai B',
        tenantPhone: '0987654321',
      })
      expect(mockSignals.record).not.toHaveBeenCalled()
    })

    it('Guest flow: Khách vãng lai chưa đăng nhập có cung cấp Tên và SĐT', async () => {
      const result = await service.create(null, {
        apartmentId: mockApartmentId,
        visitAt: FUTURE_VISIT_AT,
        method: 'video',
        tenantName: 'Khách Vãng Lai B',
        tenantPhone: '0987654321',
        note: 'Tạo tự động qua AI Chatbot',
      })

      expect(result).toBeDefined()
      expect(bookingRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: 'anonymous',
          tenantName: 'Khách Vãng Lai B',
          tenantPhone: '0987654321',
          method: 'video',
        })
      )
      expect(notificationsService.createNotification).toHaveBeenCalledWith(
        mockLandlordId,
        'Yêu cầu đặt lịch hẹn mới',
        expect.stringContaining('0987654321'),
        'BOOKING',
        expect.any(Object)
      )
    })

    it('Negative: Ném NotFoundException khi không tìm thấy căn hộ', async () => {
      apartmentRepo.findOne.mockResolvedValue(null)
      apartmentRepo.find.mockResolvedValue([])

      await expect(
        service.create(null, {
          apartmentId: new ObjectId().toString(),
          visitAt: FUTURE_VISIT_AT,
          method: 'onsite',
        })
      ).rejects.toThrow(NotFoundException)
    })

    it('Negative: Ném BadRequestException khi căn hộ chưa có chủ nhà', async () => {
      apartmentRepo.findOne.mockResolvedValue({
        _id: new ObjectId(),
        title: 'Căn hộ không chủ',
        landlordId: undefined,
      })

      await expect(
        service.create(null, {
          apartmentId: mockApartmentId,
          visitAt: FUTURE_VISIT_AT,
          method: 'onsite',
        })
      ).rejects.toThrow(BadRequestException)
    })

    it('Negative: Ném BadRequestException khi chủ nhà tự đặt lịch căn hộ của mình', async () => {
      await expect(
        service.create(mockLandlordId, {
          apartmentId: mockApartmentId,
          visitAt: FUTURE_VISIT_AT,
          method: 'onsite',
        })
      ).rejects.toThrow(BadRequestException)
    })

    describe('Kiểm tra thời điểm và trùng lịch', () => {
      const activeBooking = (overrides: Partial<Booking>): Booking => ({
        ...mockBooking,
        apartmentId: mockApartmentId,
        tenantId: new ObjectId().toString(),
        tenantPhone: '0977000111',
        status: 'pending',
        visitAt: new Date(FUTURE_VISIT_AT),
        ...overrides,
      })

      it('chặn thời điểm hẹn ở quá khứ', async () => {
        await expect(
          service.create(mockTenantId, {
            apartmentId: mockApartmentId,
            visitAt: new Date(Date.now() - 60_000).toISOString(),
            method: 'onsite',
          })
        ).rejects.toThrow('Thời điểm hẹn xem đã qua')
        expect(bookingRepo.save).not.toHaveBeenCalled()
      })

      it('chặn thời điểm hẹn không phân tích được thay vì tự lấy giờ hiện tại', async () => {
        await expect(
          service.create(mockTenantId, {
            apartmentId: mockApartmentId,
            visitAt: 'ngày mai',
            method: 'onsite',
          })
        ).rejects.toThrow('Thời điểm hẹn xem không hợp lệ')
      })

      /** Mô phỏng bộ lọc Mongo mà service gửi xuống (tenantId, tenantPhone $in, status $in, visitAt $gt). */
      const stored = (bookings: Booking[]): void => {
        bookingRepo.find.mockImplementation(
          ({ where }: { where: Record<string, unknown> }) => {
            const w = where as {
              tenantId?: string
              tenantPhone?: { $in: string[] }
              status?: { $in: string[] }
              visitAt?: { $gt: Date }
            }
            return Promise.resolve(
              bookings.filter(
                b =>
                  (w.tenantId === undefined || b.tenantId === w.tenantId) &&
                  (!w.tenantPhone ||
                    w.tenantPhone.$in.includes(b.tenantPhone ?? '')) &&
                  (!w.status || w.status.$in.includes(b.status)) &&
                  (!w.visitAt ||
                    new Date(b.visitAt).getTime() > w.visitAt.$gt.getTime())
              )
            )
          }
        )
      }
      const at = (offsetMs: number): Date =>
        new Date(new Date(FUTURE_VISIT_AT).getTime() + offsetMs)
      const HOUR = 60 * 60 * 1000

      it('cho nhiều khách khác nhau xem chung một khung giờ', async () => {
        stored([
          activeBooking({ status: 'confirmed' }),
          activeBooking({ tenantId: 'anonymous', tenantPhone: '0977000222' }),
        ])

        await expect(
          service.create(mockTenantId, {
            apartmentId: mockApartmentId,
            visitAt: FUTURE_VISIT_AT,
            method: 'onsite',
          })
        ).resolves.toBeDefined()
      })

      it('chặn khách đã đăng nhập đặt thêm lịch khi còn lịch sắp tới cho cùng căn hộ', async () => {
        stored([
          activeBooking({ tenantId: mockTenantId, visitAt: at(2 * DAY_MS) }),
        ])

        await expect(
          service.create(mockTenantId, {
            apartmentId: mockApartmentId,
            visitAt: FUTURE_VISIT_AT,
            method: 'onsite',
          })
        ).rejects.toThrow('Bạn đã có lịch xem căn hộ này')
      })

      it('lịch cũ đã qua giờ mà chủ nhà chưa xử lý không chặn khách đặt lại', async () => {
        stored([
          activeBooking({
            tenantId: mockTenantId,
            status: 'confirmed',
            visitAt: new Date(Date.now() - DAY_MS),
          }),
        ])

        await expect(
          service.create(mockTenantId, {
            apartmentId: mockApartmentId,
            visitAt: FUTURE_VISIT_AT,
            method: 'onsite',
          })
        ).resolves.toBeDefined()
      })

      it('chặn cùng khách có lịch ở căn khác cách dưới 60 phút (không thể ở hai nơi)', async () => {
        stored([
          activeBooking({
            tenantId: mockTenantId,
            apartmentId: 'apt-other',
            apartmentTitle: 'Căn hộ Masteri',
            visitAt: at(45 * 60_000),
          }),
        ])

        await expect(
          service.create(mockTenantId, {
            apartmentId: mockApartmentId,
            visitAt: FUTURE_VISIT_AT,
            method: 'onsite',
          })
        ).rejects.toThrow(
          /Bạn đã có lịch xem căn hộ "Căn hộ Masteri" lúc .*cách nhau ít nhất 60 phút/
        )
      })

      it('cho cùng khách xem căn khác khi hai lịch cách nhau từ 60 phút', async () => {
        stored([
          activeBooking({
            tenantId: mockTenantId,
            apartmentId: 'apt-other',
            visitAt: at(HOUR),
          }),
        ])

        await expect(
          service.create(mockTenantId, {
            apartmentId: mockApartmentId,
            visitAt: FUTURE_VISIT_AT,
            method: 'onsite',
          })
        ).resolves.toBeDefined()
      })

      it('nhận diện khách vãng lai theo SĐT, kể cả lịch cũ lưu dạng +84', async () => {
        stored([
          activeBooking({
            tenantId: 'anonymous',
            tenantPhone: '+84987654321',
            visitAt: at(2 * DAY_MS),
          }),
        ])

        await expect(
          service.create(null, {
            apartmentId: mockApartmentId,
            visitAt: FUTURE_VISIT_AT,
            method: 'onsite',
            tenantName: 'Khách Vãng Lai B',
            tenantPhone: '0987.654.321',
          })
        ).rejects.toThrow('Bạn đã có lịch xem căn hộ này')
      })

      it('lịch đã hủy hoặc bị từ chối không tính là trùng', async () => {
        stored([
          activeBooking({ tenantId: mockTenantId, status: 'cancelled' }),
          activeBooking({ tenantId: mockTenantId, status: 'rejected' }),
        ])

        await expect(
          service.create(mockTenantId, {
            apartmentId: mockApartmentId,
            visitAt: FUTURE_VISIT_AT,
            method: 'onsite',
          })
        ).resolves.toBeDefined()
      })

      it.each([
        ['02:00 sáng', '2099-01-09T19:00:00.000Z'],
        ['22:30 tối', '2099-01-10T15:30:00.000Z'],
      ])(
        'giờ hẹn nào ở tương lai cũng được (%s giờ VN)',
        async (_l, visitAt) => {
          await expect(
            service.create(mockTenantId, {
              apartmentId: mockApartmentId,
              visitAt,
              method: 'onsite',
            })
          ).resolves.toBeDefined()
        }
      )

      it('bắt buộc khách vãng lai có họ tên và SĐT hợp lệ (cả khi gọi từ trợ lý AI)', async () => {
        await expect(
          service.create(null, {
            apartmentId: mockApartmentId,
            visitAt: FUTURE_VISIT_AT,
            method: 'onsite',
            tenantName: 'Khách',
          })
        ).rejects.toThrow('số điện thoại Việt Nam hợp lệ')

        await expect(
          service.create(null, {
            apartmentId: mockApartmentId,
            visitAt: FUTURE_VISIT_AT,
            method: 'onsite',
            tenantPhone: '0987654321',
          })
        ).rejects.toThrow('họ tên')
      })

      it('báo rõ giờ và trạng thái lịch cũ theo giờ Việt Nam khi khách đặt trùng', async () => {
        stored([
          activeBooking({
            tenantId: mockTenantId,
            status: 'confirmed',
            visitAt: new Date('2099-01-10T02:30:00.000Z'), // 09:30 giờ VN
          }),
        ])

        await expect(
          service.create(mockTenantId, {
            apartmentId: mockApartmentId,
            visitAt: FUTURE_VISIT_AT,
            method: 'onsite',
          })
        ).rejects.toThrow(
          /lúc 09:30 10\/01\/2099 \(đã được chủ nhà xác nhận\)\. Vui lòng hủy lịch cũ/
        )
      })

      const reservation = (
        overrides: Partial<NonNullable<Apartment['rentalReservation']>>
      ): NonNullable<Apartment['rentalReservation']> => ({
        applicationId: 'app-1',
        reservedAt: new Date(),
        mode: 'application-accepted',
        ...overrides,
      })

      it.each<[string, Partial<Apartment>, string]>([
        ['đã có hợp đồng (rented)', { status: 'rented' }, 'đã có người thuê'],
        [
          'hợp đồng vừa kích hoạt, status chưa kịp đổi',
          { rentalReservation: reservation({ contractId: 'c-1' }) },
          'đã có người thuê',
        ],
        [
          'đã có khách đặt cọc',
          { rentalReservation: reservation({ mode: 'deposit-paid' }) },
          'đã có khách đặt cọc',
        ],
        [
          'chủ nhà đã duyệt hồ sơ thuê (giữ chỗ)',
          { rentalReservation: reservation({}) },
          'đang được giữ chỗ',
        ],
        ['tin đã hết hạn', { status: 'expired' }, 'đã hết hạn'],
        [
          'quá expiresAt mà job chưa đánh dấu',
          { expiresAt: new Date(Date.now() - 60_000) },
          'đã hết hạn',
        ],
        ['tin chờ duyệt', { status: 'pending' }, 'không mở nhận lịch xem'],
        ['tin bị ẩn', { status: 'unavailable' }, 'không mở nhận lịch xem'],
      ])('chặn đặt lịch khi căn hộ %s', async (_label, state, message) => {
        apartmentRepo.findOne.mockResolvedValue({ ...mockApartment, ...state })

        await expect(
          service.create(mockTenantId, {
            apartmentId: mockApartmentId,
            visitAt: FUTURE_VISIT_AT,
            method: 'onsite',
          })
        ).rejects.toThrow(message)
        expect(bookingRepo.save).not.toHaveBeenCalled()
      })

      it('mở lại nhận lịch khi giữ chỗ được nhả (hồ sơ hủy, hợp đồng kết thúc)', async () => {
        apartmentRepo.findOne.mockResolvedValue({
          ...mockApartment,
          status: 'available',
          rentalReservation: null,
          expiresAt: new Date(Date.now() + 30 * DAY_MS),
        })

        await expect(
          service.create(mockTenantId, {
            apartmentId: mockApartmentId,
            visitAt: FUTURE_VISIT_AT,
            method: 'onsite',
          })
        ).resolves.toBeDefined()
      })

      it('thông báo cho chủ nhà ghi giờ hẹn theo giờ Việt Nam', async () => {
        const visit = new Date(Date.now() + 2 * DAY_MS)
        visit.setUTCHours(2, 30, 0, 0)
        await service.create(mockTenantId, {
          apartmentId: mockApartmentId,
          visitAt: visit.toISOString(),
          method: 'onsite',
        })
        expect(notificationsService.createNotification).toHaveBeenCalledWith(
          mockLandlordId,
          'Yêu cầu đặt lịch hẹn mới',
          expect.stringContaining('vào lúc 09:30'),
          'BOOKING',
          expect.any(Object)
        )
      })
    })
  })

  describe('CreateBookingDto validation', () => {
    const toDto = (body: Record<string, unknown>): CreateBookingDto =>
      plainToInstance(CreateBookingDto, {
        apartmentId: mockApartmentId,
        visitAt: FUTURE_VISIT_AT,
        method: 'onsite',
        ...body,
      })

    it('chuẩn hóa SĐT có khoảng trắng, dấu chấm rồi chấp nhận', async () => {
      const dto = toDto({ tenantPhone: '0901 234.567', tenantName: ' An ' })
      expect(await validate(dto)).toHaveLength(0)
      expect(dto.tenantPhone).toBe('0901234567')
      expect(dto.tenantName).toBe('An')
    })

    it('từ chối SĐT sai định dạng, ghi chú quá 500 ký tự, họ tên 1 ký tự', async () => {
      const errors = await validate(
        toDto({ tenantPhone: '12345', note: 'x'.repeat(501), tenantName: 'A' })
      )
      expect(errors.map(e => e.property).sort()).toEqual([
        'note',
        'tenantName',
        'tenantPhone',
      ])
    })
  })

  describe('parseVisitAt', () => {
    // Kết quả so bằng UTC để test đúng dù máy chạy ở múi giờ nào
    it('DD/MM/YYYY HH:mm được hiểu là giờ Việt Nam (UTC+7)', () => {
      expect(service.parseVisitAt('14/08/2026 09:30')!.toISOString()).toBe(
        '2026-08-14T02:30:00.000Z'
      )
    })

    it('DD-MM-YYYY không có giờ thì mặc định 09:00 giờ Việt Nam', () => {
      expect(service.parseVisitAt('14-08-2026')!.toISOString()).toBe(
        '2026-08-14T02:00:00.000Z'
      )
    })

    it('ISO 8601 có múi giờ giữ nguyên thời điểm', () => {
      expect(
        service.parseVisitAt('2026-08-14T09:00:00.000Z')!.toISOString()
      ).toBe('2026-08-14T09:00:00.000Z')
      expect(
        service.parseVisitAt('2026-08-14T09:00:00+07:00')!.toISOString()
      ).toBe('2026-08-14T02:00:00.000Z')
    })

    it('ISO 8601 không ghi múi giờ được hiểu là giờ Việt Nam', () => {
      expect(service.parseVisitAt('2026-08-14T09:00')!.toISOString()).toBe(
        '2026-08-14T02:00:00.000Z'
      )
      expect(service.parseVisitAt('2026-08-14')!.toISOString()).toBe(
        '2026-08-14T02:00:00.000Z'
      )
    })

    it('Trả null khi nhận chuỗi rỗng, không hợp lệ hoặc ngày giờ không tồn tại', () => {
      expect(service.parseVisitAt('')).toBeNull()
      expect(service.parseVisitAt('invalid-date-string')).toBeNull()
      expect(service.parseVisitAt('31/02/2027 09:00')).toBeNull()
      expect(service.parseVisitAt('14/08/2026 25:00')).toBeNull()
      expect(service.parseVisitAt('2027-02-31T09:00:00Z')).toBeNull()
      expect(service.parseVisitAt('14/08/2026 09:30 rác')).toBeNull()
    })
  })

  describe('Booking workflow', () => {
    it('returns landlord bookings filtered by owner and status', async () => {
      bookingRepo.find.mockResolvedValue([mockBooking])

      const result = await service.findByLandlord('landlord-123', {
        status: 'pending',
        page: 1,
        limit: 20,
      })

      expect(bookingRepo.find).toHaveBeenCalledWith({
        where: { landlordId: 'landlord-123', status: 'pending' },
        order: { createdAt: 'DESC' },
      })
      expect(result.items).toEqual([mockBooking])
      expect(result.total).toBe(1)
      expect(result.totalPages).toBe(1)
    })

    it('confirms a pending booking for its landlord', async () => {
      const booking: Booking = { ...mockBooking, status: 'pending' }
      bookingRepo.findOne.mockResolvedValue(booking)

      const result = await service.updateStatus(
        validObjectIdStr,
        'landlord-123',
        'confirmed'
      )

      expect(result.status).toBe('confirmed')
      expect(bookingRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'confirmed', rejectedReason: null })
      )
      expect(
        notificationsService.updateBookingNotificationStatus
      ).toHaveBeenCalledWith(validObjectIdStr, 'confirmed')
    })

    it('không cho xác nhận lịch đã quá giờ hẹn, nhưng vẫn cho từ chối', async () => {
      const booking: Booking = {
        ...mockBooking,
        status: 'pending',
        visitAt: new Date(Date.now() - 60_000),
      }
      bookingRepo.findOne.mockResolvedValue(booking)

      await expect(
        service.updateStatus(validObjectIdStr, 'landlord-123', 'confirmed')
      ).rejects.toThrow('đã quá giờ hẹn')

      bookingRepo.findOne.mockResolvedValue({ ...booking })
      await expect(
        service.updateStatus(
          validObjectIdStr,
          'landlord-123',
          'rejected',
          'Quá giờ'
        )
      ).resolves.toMatchObject({ status: 'rejected' })
    })

    it('không cho xác nhận lịch khi căn hộ đã có người thuê trong lúc lịch còn chờ', async () => {
      bookingRepo.findOne.mockResolvedValue({
        ...mockBooking,
        apartmentId: mockApartmentId,
        status: 'pending',
      })
      apartmentRepo.findOne.mockResolvedValue({
        ...mockApartment,
        status: 'rented',
      })

      await expect(
        service.updateStatus(validObjectIdStr, 'landlord-123', 'confirmed')
      ).rejects.toThrow(
        'đã có người thuê, không nhận lịch xem. Vui lòng từ chối lịch hẹn này.'
      )
      expect(bookingRepo.save).not.toHaveBeenCalled()
    })

    it('requires a reason when rejecting a booking', async () => {
      await expect(
        service.updateStatus(validObjectIdStr, 'landlord-123', 'rejected')
      ).rejects.toThrow(BadRequestException)
      expect(bookingRepo.findOne).not.toHaveBeenCalled()
      expect(bookingRepo.save).not.toHaveBeenCalled()
    })

    it('rejects a booking update from a different landlord', async () => {
      bookingRepo.findOne.mockResolvedValue({
        ...mockBooking,
        status: 'pending',
      })

      await expect(
        service.updateStatus(validObjectIdStr, 'another-landlord', 'confirmed')
      ).rejects.toThrow('Bạn không có quyền duyệt lịch hẹn')
      expect(bookingRepo.save).not.toHaveBeenCalled()
    })

    it('cancels a pending booking for its tenant', async () => {
      bookingRepo.findOne.mockResolvedValue({
        ...mockBooking,
        status: 'pending',
      })

      const result = await service.cancel(validObjectIdStr, 'tenant-456')

      expect(result.status).toBe('cancelled')
      expect(bookingRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'cancelled' })
      )
      expect(
        notificationsService.updateBookingNotificationStatus
      ).toHaveBeenCalledWith(validObjectIdStr, 'cancelled')
    })

    it('does not allow another tenant to cancel a booking', async () => {
      bookingRepo.findOne.mockResolvedValue({
        ...mockBooking,
        status: 'pending',
      })

      await expect(
        service.cancel(validObjectIdStr, 'another-tenant')
      ).rejects.toThrow('Bạn không có quyền hủy lịch hẹn này')
      expect(bookingRepo.save).not.toHaveBeenCalled()
    })

    it('does not allow cancellation after rejection', async () => {
      bookingRepo.findOne.mockResolvedValue({
        ...mockBooking,
        status: 'rejected',
      })

      await expect(
        service.cancel(validObjectIdStr, 'tenant-456')
      ).rejects.toThrow(BadRequestException)
      expect(bookingRepo.save).not.toHaveBeenCalled()
    })

    it('returns tenant bookings from the tenant-owned query', async () => {
      bookingRepo.find.mockResolvedValue([mockBooking])

      const result = await service.findByTenant('tenant-456', {
        page: 1,
        limit: 20,
      })

      expect(bookingRepo.find).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-456' },
        order: { createdAt: 'DESC' },
      })
      expect(result.items).toEqual([mockBooking])
    })
  })

  describe('Phase 1: IDOR Protection in findOneById', () => {
    it('cho phép khách thuê chính chủ xem thông tin lịch hẹn của mình', async () => {
      mockBookingRepository.findOne.mockResolvedValue(mockBooking)

      const result = await service.findOneById(validObjectIdStr, {
        userId: 'tenant-456',
        roles: ['tenant'],
      })

      expect(result).toBeDefined()
      expect(result.tenantId).toBe('tenant-456')
      expect(result.apartmentTitle).toBe('Căn hộ Vinhomes Central Park')
    })

    it('cho phép chủ nhà chính chủ xem thông tin lịch hẹn gửi tới căn hộ của mình', async () => {
      mockBookingRepository.findOne.mockResolvedValue(mockBooking)

      const result = await service.findOneById(validObjectIdStr, {
        userId: 'landlord-123',
        roles: ['landlord'],
      })

      expect(result).toBeDefined()
      expect(result.landlordId).toBe('landlord-123')
    })

    it('cho phép nhân viên vận hành (staff) xem lịch hẹn bất kỳ', async () => {
      mockBookingRepository.findOne.mockResolvedValue(mockBooking)

      const result = await service.findOneById(validObjectIdStr, {
        userId: 'staff-999',
        roles: ['staff'],
      })

      expect(result).toBeDefined()
      expect(result._id.toString()).toBe(validObjectIdStr)
    })

    it('cho phép quản trị viên (admin) xem lịch hẹn bất kỳ', async () => {
      mockBookingRepository.findOne.mockResolvedValue(mockBooking)

      const result = await service.findOneById(validObjectIdStr, {
        userId: 'admin-001',
        roles: ['admin'],
      })

      expect(result).toBeDefined()
      expect(result._id.toString()).toBe(validObjectIdStr)
    })

    it('trả về NotFoundException (HTTP 404) khi người lạ cố tình xem lịch hẹn của người khác (IDOR Attempt)', async () => {
      mockBookingRepository.findOne.mockResolvedValue(mockBooking)

      await expect(
        service.findOneById(validObjectIdStr, {
          userId: 'stranger-999',
          roles: ['tenant'],
        })
      ).rejects.toThrow(NotFoundException)
    })

    it('trả về NotFoundException (HTTP 404) khi không tìm thấy lịch hẹn hoặc ID không tồn tại', async () => {
      mockBookingRepository.findOne.mockResolvedValue(null)

      await expect(
        service.findOneById('507f1f77bcf86cd799439099', {
          userId: 'staff-123',
          roles: ['staff'],
        })
      ).rejects.toThrow(NotFoundException)
    })

    it('trả về NotFoundException khi ID không phải là ObjectId hợp lệ', async () => {
      await expect(
        service.findOneById('invalid-mongo-id', {
          userId: 'staff-123',
          roles: ['staff'],
        })
      ).rejects.toThrow(NotFoundException)
    })
  })

  describe('Phase 2: Server-side Pagination & Status Counts in findAll', () => {
    it('truy vấn phân trang đúng skip/take và trả về statusCounts chính xác', async () => {
      const pageItems = [
        {
          ...mockBooking,
          _id: new ObjectId('507f1f77bcf86cd799439011'),
          tenantName: '',
          landlordId: '507f1f77bcf86cd799439022',
          tenantId: '507f1f77bcf86cd799439033',
        },
      ]

      mockBookingRepository.find.mockResolvedValue(pageItems)
      mockBookingRepository.countBy
        .mockResolvedValueOnce(55) // total for query
        .mockResolvedValueOnce(10) // pending
        .mockResolvedValueOnce(25) // confirmed
        .mockResolvedValueOnce(5) // rejected
        .mockResolvedValueOnce(8) // cancelled
        .mockResolvedValueOnce(7) // completed

      mockUserRepository.find.mockResolvedValue([
        {
          _id: new ObjectId('507f1f77bcf86cd799439022'),
          fullName: 'Trần Văn Landlord',
          phone: '0911222333',
          email: 'landlord@thproptech.vn',
        },
        {
          _id: new ObjectId('507f1f77bcf86cd799439033'),
          fullName: 'Lê Thị Tenant',
          phone: '0988777666',
          email: 'tenant@thproptech.vn',
        },
      ])

      const result = await service.findAll({
        status: 'confirmed',
        page: 2,
        limit: 10,
      })

      // Verify skip and take sent to bookingRepository.find
      expect(mockBookingRepository.find).toHaveBeenCalledWith({
        where: { status: 'confirmed' },
        order: { createdAt: 'DESC' },
        skip: 10,
        take: 10,
      })

      // Verify pagination results
      expect(result.total).toBe(55)
      expect(result.page).toBe(2)
      expect(result.limit).toBe(10)
      expect(result.totalPages).toBe(6)

      // Verify status counts
      expect(result.statusCounts).toEqual({
        pending: 10,
        confirmed: 25,
        rejected: 5,
        cancelled: 8,
        completed: 7,
      })

      // Verify user enrichment on current page items
      const firstItem = result.items[0]
      expect(firstItem).toBeDefined()
      expect(firstItem?.landlordName).toBe('Trần Văn Landlord')
      expect(firstItem?.tenantName).toBe('Lê Thị Tenant')
      expect(firstItem?.tenantEmail).toBe('tenant@thproptech.vn')
    })

    it('xử lý khi không có bản ghi nào trả về', async () => {
      mockBookingRepository.find.mockResolvedValue([])
      mockBookingRepository.countBy
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(0)

      const result = await service.findAll({
        page: 1,
        limit: 20,
      })

      expect(result.items).toEqual([])
      expect(result.total).toBe(0)
      expect(result.totalPages).toBe(0)
      expect(mockUserRepository.find).not.toHaveBeenCalled()
    })
  })

  describe('Phase 2: BookingQueryDto Validation', () => {
    it('báo lỗi validation khi limit vượt quá 100 (e.g. limit=500)', async () => {
      const dto = plainToInstance(BookingQueryDto, {
        limit: 500,
        page: 1,
      })

      const errors = await validate(dto)
      expect(errors.length).toBeGreaterThan(0)
      const limitError = errors.find(err => err.property === 'limit')
      expect(limitError).toBeDefined()
      expect(limitError?.constraints).toHaveProperty('max')
    })

    it('báo lỗi validation khi page nhỏ hơn 1 (e.g. page=0 hoặc âm)', async () => {
      const dto = plainToInstance(BookingQueryDto, {
        page: 0,
        limit: 20,
      })

      const errors = await validate(dto)
      expect(errors.length).toBeGreaterThan(0)
      const pageError = errors.find(err => err.property === 'page')
      expect(pageError).toBeDefined()
      expect(pageError?.constraints).toHaveProperty('min')
    })

    it('vượt qua validation khi page và limit hợp lệ trong khoảng cho phép', async () => {
      const dto = plainToInstance(BookingQueryDto, {
        page: 1,
        limit: 20,
        status: 'pending',
      })

      const errors = await validate(dto)
      expect(errors.length).toBe(0)
    })
  })

  describe('Personal Bookings statusCounts & enrichment', () => {
    it('returns statusCounts and enriched landlord info for findByTenant', async () => {
      const landlordOid = new ObjectId()
      const tenantBooking: Booking = {
        ...mockBooking,
        landlordId: landlordOid.toString(),
      }
      bookingRepo.find.mockResolvedValue([tenantBooking])
      bookingRepo.countBy
        .mockResolvedValueOnce(2)
        .mockResolvedValueOnce(3)
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(4)
      userRepo.find.mockResolvedValue([
        {
          _id: landlordOid,
          fullName: 'Chủ nhà Test',
          phone: '0909888777',
        },
      ])

      const result = await service.findByTenant('tenant-456', {
        status: 'pending',
        page: 1,
        limit: 20,
      })

      expect(result.statusCounts).toEqual({
        pending: 2,
        confirmed: 3,
        rejected: 1,
        cancelled: 0,
        completed: 4,
      })
      expect(result.items[0]).toMatchObject({
        landlordName: 'Chủ nhà Test',
        landlordPhone: '0909888777',
      })
    })

    it('returns statusCounts for findByLandlord', async () => {
      bookingRepo.find.mockResolvedValue([mockBooking])
      bookingRepo.countBy
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(2)
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(5)

      const result = await service.findByLandlord('landlord-123', {
        page: 1,
        limit: 20,
      })

      expect(result.statusCounts).toEqual({
        pending: 1,
        confirmed: 2,
        rejected: 0,
        cancelled: 1,
        completed: 5,
      })
    })
  })
})
