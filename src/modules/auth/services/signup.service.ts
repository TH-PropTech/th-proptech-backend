import { Injectable, BadRequestException, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { FindOptionsWhere, Repository } from 'typeorm'
import * as bcrypt from 'bcryptjs'
import {
  User,
  UserStatus,
  CUSTOMER_ROLES,
} from '../../users/schemas/user.schema'
import { Notification } from '../../notifications/schemas/notification.schema'
import { EmailService } from './email.service'

import { IsString, IsEmail, Length, Matches } from 'class-validator'
import { Transform } from 'class-transformer'
import { Otp, EmailOtpRecord } from '../schemas/otp.schema'
import { KindScopedOtpRepository } from '../utils/otp.repository'
import {
  IsStrongPassword,
  IsVnPhone,
  emailMatch,
  normalizeEmail,
} from '../dto/auth-field-rules'
import {
  FULL_NAME_MAX_LENGTH,
  FULL_NAME_MIN_LENGTH,
  vnPhoneVariants,
} from '../../users/dto/update-user-profile.dto'

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value

export class SignupDto {
  @Transform(({ value }) => normalizeEmail(value))
  @IsEmail({}, { message: 'Email không hợp lệ' })
  email!: string

  @IsVnPhone()
  phone!: string

  @IsStrongPassword()
  password!: string

  @Transform(trimString)
  @IsString({ message: 'Họ tên phải là chuỗi' })
  @Length(FULL_NAME_MIN_LENGTH, FULL_NAME_MAX_LENGTH, {
    message: `Họ tên phải dài từ ${FULL_NAME_MIN_LENGTH} đến ${FULL_NAME_MAX_LENGTH} ký tự`,
  })
  fullName!: string

  @IsString({ message: 'Mã OTP phải là chuỗi' })
  @Matches(/^\d{6}$/, { message: 'Mã OTP gồm 6 chữ số' })
  otp!: string
}

@Injectable()
export class SignupService {
  private readonly logger = new Logger(SignupService.name)
  private readonly emailOtpRepository: KindScopedOtpRepository<EmailOtpRecord>

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(Otp)
    otpRepository: Repository<Otp>,
    private readonly emailService: EmailService
  ) {
    this.emailOtpRepository = new KindScopedOtpRepository(
      otpRepository,
      'email'
    )
  }

  /**
   * Yêu cầu gửi mã OTP để đăng ký tài khoản mới
   */
  async requestSignupOtp(email: string, phone: string): Promise<void> {
    const existingEmail = await this.userRepository.findOne({
      where: { email: emailMatch(email) } as unknown as FindOptionsWhere<User>,
    })
    if (existingEmail) {
      throw new BadRequestException('Email đã được đăng ký trên hệ thống')
    }

    const existingPhone = await this.userRepository.findOne({
      where: {
        phone: { $in: vnPhoneVariants(phone) },
      } as unknown as FindOptionsWhere<User>,
    })
    if (existingPhone) {
      throw new BadRequestException(
        'Số điện thoại đã được đăng ký trên hệ thống'
      )
    }

    // Sinh OTP 6 chữ số ngẫu nhiên
    const otpCode = Math.floor(100000 + Math.random() * 900000).toString()
    const expiredAt = new Date()
    expiredAt.setMinutes(expiredAt.getMinutes() + 5) // Hết hạn sau 5 phút

    const emailOtp = this.emailOtpRepository.create({
      email,
      otpCode,
      action: 'signup',
      isUsed: false,
      expiredAt,
    })

    await this.emailOtpRepository.save(emailOtp)

    // Gửi email OTP
    await this.emailService.sendOtpMail(email, otpCode, 'Đăng ký tài khoản')
  }

  /**
   * Đăng ký tài khoản cục bộ mới (yêu cầu OTP)
   */
  async signup(dto: SignupDto): Promise<User> {
    // 1. Kiểm tra định dạng và dữ liệu trùng lặp trước
    const existingEmail = await this.userRepository.findOne({
      where: {
        email: emailMatch(dto.email),
      } as unknown as FindOptionsWhere<User>,
    })
    if (existingEmail) {
      throw new BadRequestException('Email đã được đăng ký trên hệ thống')
    }

    const existingPhone = await this.userRepository.findOne({
      where: {
        phone: { $in: vnPhoneVariants(dto.phone) },
      } as unknown as FindOptionsWhere<User>,
    })
    if (existingPhone) {
      throw new BadRequestException(
        'Số điện thoại đã được đăng ký trên hệ thống'
      )
    }

    // 2. Xác thực mã OTP đăng ký sau khi xác thực dữ liệu thành công
    const otpRecord = await this.emailOtpRepository.findOne({
      where: {
        email: dto.email,
        otpCode: dto.otp,
        action: 'signup',
        isUsed: false,
      },
    })

    if (!otpRecord || new Date() > otpRecord.expiredAt) {
      throw new BadRequestException('Mã OTP không chính xác hoặc đã hết hạn')
    }

    otpRecord.isUsed = true
    await this.emailOtpRepository.save(otpRecord)

    // 2. Mã hóa mật khẩu
    const passwordHash = await bcrypt.hash(dto.password, 10)

    // 3. Khởi tạo tài khoản
    const newUser = this.userRepository.create({
      email: dto.email,
      phone: dto.phone,
      fullName: dto.fullName,
      passwordHash,
      roles: [...CUSTOMER_ROLES],
      status: UserStatus.ACTIVE,
      kycStatus: 'not-started',
      twoFactor: {
        enabled: false,
      },
      smartOTP: {
        enabled: false,
        maxDevices: 1,
        registeredDevices: 0,
        otpAttempts: 0,
      },
    })

    const savedUser = await this.userRepository.save(newUser)

    // Gửi email chào mừng thành viên mới
    try {
      await this.emailService.sendWelcomeMail(
        savedUser.email,
        savedUser.fullName
      )
    } catch (err) {
      this.logger.warn(
        `Không thể gửi email chào mừng tới ${savedUser.email}:`,
        err
      )
    }

    // 4. Tạo thông báo chào mừng
    try {
      const welcomeNotification = this.notificationRepository.create({
        userId: savedUser._id.toString(),
        title: 'Chào mừng thành viên mới!',
        body: `Chào mừng ${dto.fullName} đến với hệ thống TH PropTech. Vui lòng hoàn thành KYC để bắt đầu giao dịch căn hộ.`,
        type: 'SYSTEM',
        isRead: false,
        data: {},
      })
      await this.notificationRepository.save(welcomeNotification)
    } catch {
      // Bỏ qua lỗi gửi thông báo để không block luồng đăng ký chính
    }

    return savedUser
  }
}
