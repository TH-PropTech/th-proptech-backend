import { Type } from 'class-transformer'
import { IsInt, IsOptional, Max, Min } from 'class-validator'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export const MY_RECOMMENDATIONS_DEFAULT_LIMIT = 6

/** Query của GET /recommendations/me. */
export class MyRecommendationsQueryDto {
  @ApiPropertyOptional({
    example: MY_RECOMMENDATIONS_DEFAULT_LIMIT,
    minimum: 1,
    maximum: 12,
    description: 'Số căn hộ tối đa trả về',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  limit?: number
}

export class PersonalRecommendationItemDto {
  @ApiProperty({ example: '60d5ec4b8f72a43b64f78e41' })
  id!: string

  @ApiProperty({ example: 'Vinhomes Central Park' })
  name!: string

  @ApiProperty({
    example: 'Phường Thạnh Mỹ Tây, Thành phố Hồ Chí Minh',
    description: 'Nhãn khu vực hiển thị',
  })
  district!: string

  @ApiProperty({ example: 'Thành phố Hồ Chí Minh' })
  city!: string

  @ApiProperty({ example: 'Phường Thạnh Mỹ Tây' })
  ward!: string

  @ApiProperty({ example: 5500000 })
  rent_price!: number

  @ApiProperty({ example: 2 })
  rooms!: number

  @ApiPropertyOptional({ example: 'https://example.com/a.jpg' })
  image_url?: string

  @ApiProperty({
    example: ['Trong ngân sách', 'Đúng khu vực'],
    description: 'Tối đa 2 lý do ngắn',
    type: [String],
  })
  reasons!: string[]
}

export class PersonalRecommendationsDto {
  @ApiProperty({ description: 'Người dùng đã lưu nhu cầu thuê hay chưa' })
  hasNeeds!: boolean

  @ApiProperty({
    description: 'Kết quả có phải sau khi nới trần giá hay không',
  })
  relaxed!: boolean

  @ApiProperty({ type: [PersonalRecommendationItemDto] })
  items!: PersonalRecommendationItemDto[]
}
