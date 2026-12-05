import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import {
  IsNotEmpty,
  IsString,
  IsDateString,
  IsIn,
  IsOptional,
  Length,
  Matches,
  MaxLength,
} from 'class-validator'
import {
  FULL_NAME_MAX_LENGTH,
  FULL_NAME_MIN_LENGTH,
  VN_PHONE_REGEX,
  normalizePhone,
} from '../../users/dto/update-user-profile.dto'

/** Khớp `maxLength` của ô ghi chú trên form đặt lịch Web. */
export const BOOKING_NOTE_MAX_LENGTH = 500

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value

export class CreateBookingDto {
  @ApiProperty({ description: 'ID căn hộ muốn xem' })
  @IsNotEmpty()
  @IsString()
  apartmentId!: string

  @ApiProperty({
    description: 'Thời điểm hẹn xem nhà (ISO 8601), phải ở tương lai',
  })
  @IsNotEmpty()
  @IsDateString()
  visitAt!: string

  @ApiProperty({ enum: ['onsite', 'video'], description: 'Hình thức xem' })
  @IsIn(['onsite', 'video'])
  method!: 'onsite' | 'video'

  @ApiPropertyOptional({
    description: 'Ghi chú thêm',
    maxLength: BOOKING_NOTE_MAX_LENGTH,
  })
  @IsOptional()
  @IsString()
  @MaxLength(BOOKING_NOTE_MAX_LENGTH, {
    message: `Ghi chú tối đa ${BOOKING_NOTE_MAX_LENGTH} ký tự`,
  })
  note?: string | null | undefined

  @ApiPropertyOptional({
    description:
      'Họ tên khách thuê (bắt buộc với khách chưa đăng nhập, 2–100 ký tự)',
  })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Length(FULL_NAME_MIN_LENGTH, FULL_NAME_MAX_LENGTH, {
    message: `Họ tên phải dài từ ${FULL_NAME_MIN_LENGTH} đến ${FULL_NAME_MAX_LENGTH} ký tự`,
  })
  tenantName?: string | null | undefined

  @ApiPropertyOptional({
    description:
      'Số điện thoại khách thuê (bắt buộc với khách chưa đăng nhập, định dạng Việt Nam)',
    example: '0912345678',
  })
  @IsOptional()
  @Transform(({ value }) => normalizePhone(value))
  @IsString()
  @Matches(VN_PHONE_REGEX, {
    message: 'Số điện thoại không đúng định dạng Việt Nam',
  })
  tenantPhone?: string | null | undefined
}
