import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Optional,
} from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { ObjectId } from 'mongodb'
import * as bcrypt from 'bcryptjs'
import {
  User,
  UserStatus,
  type UserRoleName,
  DEFAULT_NOTIFICATION_PREFERENCES,
} from '../schemas/user.schema'
import { UpdateUserProfileDto } from '../dto/update-user-profile.dto'
import { NotificationPreferencesDto } from '../dto/notification-preferences.dto'
import { RentalNeedsDto, UpdateRentalNeedsDto } from '../dto/rental-needs.dto'
import { CreateStaffUserDto } from '../dto/create-staff-user.dto'
import { QueryUsersDto } from '../dto/query-users.dto'
import {
  SessionListResponseDto,
  SessionItemDto,
} from '../dto/session-response.dto'
import { SessionsService, maskIp } from '../../auth/services/sessions.service'

/** Bỏ `smartOTP.devices` khỏi phản hồi; giữ phần còn lại */
function withoutSmartOtpDevices(
  smartOTP: User['smartOTP']
): Record<string, unknown> {
  if (!smartOTP) return {}
  const { devices, ...rest } = smartOTP
  void devices
  return { smartOTP: rest }
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @Optional()
    private readonly sessionsService?: SessionsService
  ) {}

  async getMe(userId: string): Promise<Record<string, unknown>> {
    let objectId: ObjectId
    try {
      objectId = new ObjectId(userId)
    } catch {
      throw new NotFoundException('Tài khoản không tồn tại')
    }

    const user = await this.userRepository.findOne({
      where: { _id: objectId },
    })

    if (!user) {
      throw new NotFoundException('Tài khoản không tồn tại')
    }

    const { passwordHash, pin, twoFactor, smartOTP, ...safeUser } = user
    void passwordHash

    return {
      ...safeUser,
      ...(smartOTP ? withoutSmartOtpDevices(smartOTP) : {}),
      notificationPreferences:
        user.notificationPreferences ?? DEFAULT_NOTIFICATION_PREFERENCES,
      hasPin: !!pin?.hash,
      pinSetAt: pin?.setAt || null,
      twoFactorEnabled: twoFactor?.enabled || false,
      twoFactorEnabledAt: twoFactor?.enabledAt || null,
    }
  }

  async updateProfile(
    userId: string,
    dto: UpdateUserProfileDto
  ): Promise<Record<string, unknown>> {
    let objectId: ObjectId
    try {
      objectId = new ObjectId(userId)
    } catch {
      throw new NotFoundException('Tài khoản không tồn tại')
    }

    const user = await this.userRepository.findOne({
      where: { _id: objectId },
    })

    if (!user) {
      throw new NotFoundException('Tài khoản không tồn tại')
    }

    // Nếu sửa số điện thoại, kiểm tra xem số đó đã có tài khoản khác dùng chưa
    if (dto.phone && dto.phone !== user.phone) {
      const existing = await this.userRepository.findOne({
        where: { phone: dto.phone },
      })
      if (existing && existing._id.toString() !== user._id.toString()) {
        const message = 'Số điện thoại đã được sử dụng bởi tài khoản khác'
        throw new BadRequestException({
          statusCode: 400,
          error: 'Bad Request',
          message,
          errors: [{ field: 'phone', message }],
        })
      }
    }

    const updateData: Partial<User> = {
      updatedAt: new Date(),
    }
    if (dto.fullName !== undefined) {
      updateData.fullName = dto.fullName
    }
    if (dto.phone !== undefined) {
      updateData.phone = dto.phone
    }

    await this.userRepository.update(user._id, updateData as never)

    return this.getMe(userId)
  }

  async getNotificationPreferences(
    userId: string
  ): Promise<NotificationPreferencesDto> {
    let objectId: ObjectId
    try {
      objectId = new ObjectId(userId)
    } catch {
      throw new NotFoundException('Tài khoản không tồn tại')
    }

    const user = await this.userRepository.findOne({
      where: { _id: objectId },
    })

    if (!user) {
      throw new NotFoundException('Tài khoản không tồn tại')
    }

    return {
      email:
        user.notificationPreferences?.email ??
        DEFAULT_NOTIFICATION_PREFERENCES.email,
      push:
        user.notificationPreferences?.push ??
        DEFAULT_NOTIFICATION_PREFERENCES.push,
    }
  }

  async updateNotificationPreferences(
    userId: string,
    dto: NotificationPreferencesDto
  ): Promise<NotificationPreferencesDto> {
    let objectId: ObjectId
    try {
      objectId = new ObjectId(userId)
    } catch {
      throw new NotFoundException('Tài khoản không tồn tại')
    }

    const user = await this.userRepository.findOne({
      where: { _id: objectId },
    })

    if (!user) {
      throw new NotFoundException('Tài khoản không tồn tại')
    }

    const preferences: NotificationPreferencesDto = {
      email: dto.email,
      push: dto.push,
    }

    await this.userRepository.update(user._id, {
      notificationPreferences: preferences,
      updatedAt: new Date(),
    })

    return preferences
  }

  /** Nhu cầu thuê đã lưu; `null` khi người dùng chưa từng lưu. */
  async getRentalNeeds(userId: string): Promise<RentalNeedsDto | null> {
    const user = await this.findUserOrThrow(userId)
    const needs = user.rentalNeeds
    if (!needs) return null
    return { ...needs, updatedAt: new Date(needs.updatedAt).toISOString() }
  }

  /**
   * Thay toàn bộ nhu cầu thuê bằng dữ liệu mới (ghi đè, không merge).
   * Chỉ chạm cột `rentalNeeds`, không đổi `preferences` hay tùy chọn thông báo.
   */
  async updateRentalNeeds(
    userId: string,
    dto: UpdateRentalNeedsDto
  ): Promise<RentalNeedsDto> {
    const user = await this.findUserOrThrow(userId)
    const updatedAt = new Date()
    const rentalNeeds = {
      monthlyBudget: dto.monthlyBudget,
      city: dto.city.trim(),
      ward: dto.ward.trim(),
      bedrooms: dto.bedrooms,
      needsGym: dto.needsGym,
      needsParking: dto.needsParking,
      updatedAt,
    }
    await this.userRepository.update(user._id, { rentalNeeds, updatedAt })
    return { ...rentalNeeds, updatedAt: updatedAt.toISOString() }
  }

  private async findUserOrThrow(userId: string): Promise<User> {
    if (!ObjectId.isValid(userId)) {
      throw new NotFoundException('Tài khoản không tồn tại')
    }
    const user = await this.userRepository.findOne({
      where: { _id: new ObjectId(userId) },
    })
    if (!user) throw new NotFoundException('Tài khoản không tồn tại')
    return user
  }

  async getUserSessions(
    userId: string,
    currentSessionId?: string
  ): Promise<SessionListResponseDto> {
    if (!this.sessionsService) {
      return { items: [] }
    }

    const sessions =
      await this.sessionsService.findActiveSessionsByUserId(userId)

    const items: SessionItemDto[] = sessions.map(s => {
      const id = s._id.toString()
      return {
        id,
        deviceLabel: s.deviceLabel,
        ipMasked: maskIp(s.ip),
        lastActiveAt: s.lastActiveAt,
        isCurrent: currentSessionId ? id === currentSessionId : false,
      }
    })

    return { items }
  }

  async revokeSession(
    userId: string,
    sessionId: string,
    currentSessionId?: string
  ): Promise<void> {
    if (currentSessionId && currentSessionId === sessionId) {
      throw new BadRequestException(
        'Không thể thu hồi phiên hiện tại qua endpoint này. Vui lòng sử dụng chức năng đăng xuất.'
      )
    }

    if (!this.sessionsService) {
      throw new NotFoundException('Phiên đăng nhập không tồn tại')
    }

    const success = await this.sessionsService.revokeSession(userId, sessionId)
    if (!success) {
      throw new NotFoundException(
        'Phiên đăng nhập không tồn tại hoặc không thuộc về tài khoản này'
      )
    }
  }

  /**
   * Tạo tài khoản nhân viên nội bộ mới với roles = ['staff'] và status = 'active'
   * [uc_manage_users]
   */
  async createStaffUser(
    dto: CreateStaffUserDto
  ): Promise<Record<string, unknown>> {
    const email = dto.email.toLowerCase().trim()
    const phone = dto.phone.trim()

    const existingEmail = await this.userRepository.findOne({
      where: { email },
    })
    if (existingEmail) {
      throw new BadRequestException('Email đã được sử dụng bởi tài khoản khác')
    }

    const existingPhone = await this.userRepository.findOne({
      where: { phone },
    })
    if (existingPhone) {
      throw new BadRequestException(
        'Số điện thoại đã được sử dụng bởi tài khoản khác'
      )
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10)
    const now = new Date()

    const staffUser = this.userRepository.create({
      fullName: dto.fullName.trim(),
      email,
      phone,
      passwordHash: hashedPassword,
      roles: ['staff'],
      status: UserStatus.ACTIVE,
      kycStatus: 'not-started',
      walletAddress: null,
      createdAt: now,
      updatedAt: now,
    })

    const saved = await this.userRepository.save(staffUser)
    const {
      passwordHash: _omittedHash,
      pin,
      twoFactor,
      smartOTP,
      ...safeUser
    } = saved
    void _omittedHash
    void pin
    void twoFactor
    return {
      ...safeUser,
      ...withoutSmartOtpDevices(smartOTP),
      hasPin: false,
      twoFactorEnabled: false,
    }
  }

  /**
   * Cập nhật trạng thái hoạt động tài khoản (active hoặc suspended)
   * Ngăn chặn admin tự khóa chính mình
   * [uc_manage_users]
   */
  async updateUserStatus(
    targetUserId: string,
    currentAdminId: string,
    status: UserStatus
  ): Promise<{ success: boolean; userId: string; status: UserStatus }> {
    if (targetUserId === currentAdminId) {
      throw new BadRequestException(
        'Không thể tự cập nhật trạng thái của chính tài khoản hiện tại'
      )
    }

    let objectId: ObjectId
    try {
      objectId = new ObjectId(targetUserId)
    } catch {
      throw new NotFoundException('Người dùng không tồn tại')
    }

    const user = await this.userRepository.findOne({
      where: { _id: objectId },
    })

    if (!user) {
      throw new NotFoundException('Người dùng không tồn tại')
    }

    await this.userRepository.update(user._id, {
      status,
      updatedAt: new Date(),
    })

    return {
      success: true,
      userId: targetUserId,
      status,
    }
  }

  /**
   * Lấy danh sách người dùng có hỗ trợ tìm kiếm, lọc vai trò/trạng thái và phân trang
   * [uc_manage_users]
   */
  async getUsers(query?: QueryUsersDto): Promise<
    | {
        items: Record<string, unknown>[]
        total: number
        page: number
        limit: number
        totalPages: number
      }
    | Record<string, unknown>[]
  > {
    const allUsers = await this.userRepository.find()

    let filtered = allUsers

    if (query?.search) {
      const searchLower = query.search.toLowerCase().trim()
      filtered = filtered.filter(
        u =>
          (u.fullName && u.fullName.toLowerCase().includes(searchLower)) ||
          (u.email && u.email.toLowerCase().includes(searchLower)) ||
          (u.phone && u.phone.includes(searchLower))
      )
    }

    if (query?.role && query.role !== 'all') {
      if (query.role === 'customer') {
        filtered = filtered.filter(
          u => u.roles?.includes('tenant') || u.roles?.includes('landlord')
        )
      } else {
        filtered = filtered.filter(u =>
          u.roles?.includes(query.role as UserRoleName)
        )
      }
    }

    if (query?.status && query.status !== 'all') {
      filtered = filtered.filter(u => u.status === query.status)
    }

    // Sắp xếp người dùng mới nhất lên trước
    filtered.sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0
      return timeB - timeA
    })

    const mapSafeUser = (user: User): Record<string, unknown> => {
      const { passwordHash, pin, twoFactor, smartOTP, ...safeUser } = user
      void passwordHash
      return {
        ...safeUser,
        ...withoutSmartOtpDevices(smartOTP),
        hasPin: !!pin?.hash,
        twoFactorEnabled: twoFactor?.enabled || false,
      }
    }

    // Nếu không có tham số page, trả về mảng trực tiếp để giữ tương thích ngược
    if (query?.page === undefined) {
      return filtered.map(mapSafeUser)
    }

    const total = filtered.length
    const page = Math.max(1, query.page || 1)
    const limit = Math.max(1, Math.min(100, query.limit || 20))
    const skip = (page - 1) * limit
    const paginated = filtered.slice(skip, skip + limit)

    return {
      items: paginated.map(mapSafeUser),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    }
  }
}
