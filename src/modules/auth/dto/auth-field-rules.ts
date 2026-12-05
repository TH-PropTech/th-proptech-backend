import { applyDecorators } from '@nestjs/common'
import { Transform } from 'class-transformer'
import { IsString, Matches, MinLength } from 'class-validator'
import {
  VN_PHONE_REGEX,
  normalizePhone,
} from '../../users/dto/update-user-profile.dto'

/** Giữ đồng bộ với `registerSchema` ở frontend (features/auth/model/auth-validation.ts). */
export const PASSWORD_MIN_LENGTH = 8

/**
 * Chính sách mật khẩu dùng chung cho đăng ký và đặt lại mật khẩu:
 * tối thiểu 8 ký tự, có ít nhất 1 chữ viết hoa và 1 chữ số.
 */
export function IsStrongPassword(): PropertyDecorator {
  return applyDecorators(
    IsString({ message: 'Mật khẩu phải là chuỗi' }),
    MinLength(PASSWORD_MIN_LENGTH, {
      message: `Mật khẩu tối thiểu ${PASSWORD_MIN_LENGTH} ký tự`,
    }),
    Matches(/[A-Z]/, { message: 'Mật khẩu cần ít nhất 1 chữ viết hoa' }),
    Matches(/[0-9]/, { message: 'Mật khẩu cần ít nhất 1 chữ số' })
  )
}

/** Email lưu và so sánh ở dạng chữ thường, bỏ khoảng trắng đầu cuối. */
export const normalizeEmail = (value: unknown): unknown =>
  typeof value === 'string' ? value.trim().toLowerCase() : value

/**
 * Điều kiện Mongo khớp email không phân biệt hoa thường, để tài khoản cũ lưu
 * "Thach@Gmail.com" vẫn bị coi là trùng và vẫn đăng nhập được bằng "thach@gmail.com".
 */
export function emailMatch(email: string): { $regex: string; $options: 'i' } {
  const escaped = email.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return { $regex: `^${escaped}$`, $options: 'i' }
}

/**
 * Số điện thoại Việt Nam, chuẩn hóa trước khi kiểm tra. Dùng cho cả bước xin OTP
 * và bước đăng ký để hai bước kiểm tra trùng trên cùng một giá trị.
 */
export function IsVnPhone(): PropertyDecorator {
  return applyDecorators(
    Transform(({ value }) => normalizePhone(value)),
    IsString({ message: 'Số điện thoại phải là chuỗi' }),
    Matches(VN_PHONE_REGEX, {
      message: 'Số điện thoại không đúng định dạng Việt Nam',
    })
  )
}
