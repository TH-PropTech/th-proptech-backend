import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator'

export class RespondRentalApplicationDto {
  @ApiProperty({ enum: ['accepted', 'rejected'] })
  @IsEnum(['accepted', 'rejected'])
  status!: 'accepted' | 'rejected'

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  reasonCode!: string

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  expectedRevision?: number

  @ApiPropertyOptional({ maxLength: 128 })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string

  /**
   * @deprecated Bị bỏ qua. Thao tác chấp thuận hồ sơ không còn yêu cầu Chủ nhà xác nhận hoa hồng.
   */
  @ApiPropertyOptional({
    maxLength: 64,
    description: 'Deprecated: bị bỏ qua, không còn yêu cầu xác nhận phí.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  landlordFeeAck?: string
}
