import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  MaxLength,
} from 'class-validator'
import { MAX_MAINTENANCE_REQUEST_IMAGES } from '../schemas/contract.schema'

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value

export class CreateMaintenanceRequestDto {
  @ApiProperty({ minLength: 10, maxLength: 1000 })
  @Transform(trim)
  @IsString()
  @Length(10, 1000, { message: 'Mô tả cần từ 10 đến 1000 ký tự.' })
  description!: string

  @ApiPropertyOptional({
    type: [String],
    maxItems: MAX_MAINTENANCE_REQUEST_IMAGES,
    description: 'URL ảnh đã tải lên qua POST /apartments/upload',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_MAINTENANCE_REQUEST_IMAGES, {
    message: `Tối đa ${MAX_MAINTENANCE_REQUEST_IMAGES} ảnh.`,
  })
  @IsUrl({ require_tld: false }, { each: true })
  images?: string[]
}

export class ResolveMaintenanceRequestDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string
}

export class MaintenanceRequestDto {
  @ApiProperty() id!: string
  @ApiProperty() description!: string
  @ApiProperty({ type: [String] }) images!: string[]
  @ApiProperty({ enum: ['pending', 'resolved'] }) status!:
    | 'pending'
    | 'resolved'
  @ApiProperty({ nullable: true, type: String }) resolutionNote!: string | null
  @ApiProperty() createdAt!: string
  @ApiProperty({ nullable: true, type: String }) resolvedAt!: string | null
}
