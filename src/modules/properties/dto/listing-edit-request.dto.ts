import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator'
import {
  LISTING_EDIT_REQUEST_STATUSES,
  type ListingEditRequestStatus,
} from '../schemas/listing-edit-request.schema'

export class CreateListingEditRequestDto {
  @ApiProperty() @IsString() @IsNotEmpty() apartmentId!: string

  @ApiProperty({ description: 'Nội dung cần chỉnh sửa trên tin đăng' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  note!: string
}

export class ResolveListingEditRequestDto {
  @ApiProperty({ enum: ['done', 'declined'] })
  @IsIn(['done', 'declined'])
  resolution!: Exclude<ListingEditRequestStatus, 'open'>

  @ApiPropertyOptional({ description: 'Ghi chú gửi lại cho chủ nhà' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  staffNote?: string
}

export class ListingEditRequestQueryDto {
  @ApiPropertyOptional({ enum: LISTING_EDIT_REQUEST_STATUSES, default: 'open' })
  @IsOptional()
  @IsIn(LISTING_EDIT_REQUEST_STATUSES)
  status?: ListingEditRequestStatus

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number
}

export class MyListingEditRequestsQueryDto {
  @ApiPropertyOptional({ description: 'Chỉ lấy yêu cầu của một tin' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  apartmentId?: string
}
