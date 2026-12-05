import {
  BadRequestException,
  ValidationError,
  ValidationPipe,
} from '@nestjs/common'
import { IsOptional, IsString, Length, Matches } from 'class-validator'
import { ApiPropertyOptional } from '@nestjs/swagger'
import { Transform } from 'class-transformer'

export const VN_PHONE_REGEX = /^(0|\+84)(3|5|7|8|9)[0-9]{8}$/
/**
 * Đưa SĐT về một dạng duy nhất để so trùng: bỏ khoảng trắng, dấu chấm, gạch ngang
 * và đổi đầu số "+84" thành "0" ("+84 912.345.678" thành "0912345678").
 */
export const normalizePhone = (value: unknown): unknown => {
  if (typeof value !== 'string') return value
  const compact = value.replace(/[\s.-]/g, '')
  return /^\+84\d{9}$/.test(compact) ? `0${compact.slice(3)}` : compact
}

/**
 * Các dạng có thể đã lưu của cùng một SĐT ("0912345678" và "+84912345678"),
 * để tra trùng/đăng nhập vẫn khớp dữ liệu cũ lưu theo dạng "+84".
 */
export function vnPhoneVariants(phone: string): string[] {
  const local = normalizePhone(phone) as string
  // Không phải SĐT Việt Nam (email, số cũ khác định dạng): giữ nguyên để vẫn khớp chính xác
  return /^0\d{9}$/.test(local)
    ? [local, `+84${local.slice(1)}`]
    : [phone.trim()]
}
// Giữ đồng bộ với frontend (profile-edit-form.tsx) và mobile (profile-edit-modal.tsx)
export const FULL_NAME_MIN_LENGTH = 2
export const FULL_NAME_MAX_LENGTH = 100

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value

export class UpdateUserProfileDto {
  @ApiPropertyOptional({
    description: 'Họ và tên hiển thị (2–100 ký tự sau khi cắt khoảng trắng)',
    example: 'Nguyễn Văn A',
    minLength: FULL_NAME_MIN_LENGTH,
    maxLength: FULL_NAME_MAX_LENGTH,
  })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Length(FULL_NAME_MIN_LENGTH, FULL_NAME_MAX_LENGTH, {
    message: `Họ tên phải dài từ ${FULL_NAME_MIN_LENGTH} đến ${FULL_NAME_MAX_LENGTH} ký tự`,
  })
  fullName?: string

  @ApiPropertyOptional({
    description: 'Số điện thoại Việt Nam hợp lệ',
    example: '0912345678',
  })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Matches(VN_PHONE_REGEX, {
    message: 'Số điện thoại không đúng định dạng Việt Nam',
  })
  phone?: string
}

export interface ProfileFieldError {
  field: string
  message: string
}

/** Pipe cho PATCH /users/me: lỗi 400 kèm `errors[{field,message}]` để client gán đúng ô. */
export function createProfileValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (
      validationErrors: ValidationError[] = []
    ): BadRequestException => {
      const errors: ProfileFieldError[] = validationErrors.flatMap(e =>
        Object.values(e.constraints ?? {}).map(message => ({
          field: e.property,
          message,
        }))
      )
      return new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: errors.map(e => e.message),
        errors,
      })
    },
  })
}
