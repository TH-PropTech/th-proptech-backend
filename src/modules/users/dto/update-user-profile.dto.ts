import {
  BadRequestException,
  ValidationError,
  ValidationPipe,
} from '@nestjs/common'
import { IsOptional, IsString, Length, Matches } from 'class-validator'
import { ApiPropertyOptional } from '@nestjs/swagger'
import { Transform } from 'class-transformer'

export const VN_PHONE_REGEX = /^(0|\+84)(3|5|7|8|9)[0-9]{8}$/
/** Bỏ khoảng trắng, dấu chấm, gạch ngang để số kiểu "0901 234 567" vẫn khớp `VN_PHONE_REGEX`. */
export const normalizePhone = (value: unknown): unknown =>
  typeof value === 'string' ? value.replace(/[\s.-]/g, '') : value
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
