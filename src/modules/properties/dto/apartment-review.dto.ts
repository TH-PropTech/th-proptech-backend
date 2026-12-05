import { ApiProperty } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import {
  IsInt,
  IsString,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator'

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value

export class ReviewRatingsDto {
  @ApiProperty({ minimum: 1, maximum: 5, description: 'Mức độ phản hồi' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  responsiveness!: number

  @ApiProperty({ minimum: 1, maximum: 5, description: 'Chất lượng căn hộ' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  quality!: number

  @ApiProperty({ minimum: 1, maximum: 5, description: 'Hỗ trợ bảo trì' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  maintenance!: number

  @ApiProperty({ minimum: 1, maximum: 5, description: 'Thực hiện cam kết' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  commitment!: number
}

export class CreateApartmentReviewDto {
  @ApiProperty({ type: ReviewRatingsDto })
  @ValidateNested()
  @Type(() => ReviewRatingsDto)
  ratings!: ReviewRatingsDto

  @ApiProperty({ minLength: 10, maxLength: 1000 })
  @Transform(trim)
  @IsString()
  @Length(10, 1000, { message: 'Nhận xét cần từ 10 đến 1000 ký tự.' })
  comment!: string
}

export class ApartmentReviewDto {
  @ApiProperty() id!: string
  @ApiProperty({ example: 'Trần Minh H.' }) authorName!: string
  @ApiProperty({ type: ReviewRatingsDto }) ratings!: ReviewRatingsDto
  @ApiProperty({ example: 4.5 }) overall!: number
  @ApiProperty() comment!: string
  @ApiProperty() createdAt!: string
}

export class ApartmentReviewAveragesDto extends ReviewRatingsDto {
  @ApiProperty() overall!: number
}

export class ApartmentReviewListDto {
  @ApiProperty({ type: [ApartmentReviewDto] }) items!: ApartmentReviewDto[]
  @ApiProperty() count!: number
  @ApiProperty({ type: ApartmentReviewAveragesDto, nullable: true })
  averages!: ApartmentReviewAveragesDto | null
}
