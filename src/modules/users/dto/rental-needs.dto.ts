import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator'
import { ApiProperty } from '@nestjs/swagger'

export const RENTAL_BUDGET_MIN = 500_000
export const RENTAL_BUDGET_MAX = 500_000_000

/** Body của PUT /users/me/rental-needs: thay toàn bộ nhu cầu thuê đã lưu. */
export class UpdateRentalNeedsDto {
  @ApiProperty({
    example: 6000000,
    description: 'Ngân sách thuê mỗi tháng (VND)',
    minimum: RENTAL_BUDGET_MIN,
    maximum: RENTAL_BUDGET_MAX,
  })
  @IsInt()
  @Min(RENTAL_BUDGET_MIN)
  @Max(RENTAL_BUDGET_MAX)
  monthlyBudget!: number

  @ApiProperty({
    example: 'Thành phố Hồ Chí Minh',
    description: 'Tỉnh/Thành mong muốn thuê',
    maxLength: 100,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  city!: string

  @ApiProperty({
    example: 'Phường Thảo Điền',
    description: 'Phường mong muốn; chuỗi rỗng nghĩa là bất kỳ phường nào',
    maxLength: 100,
  })
  @IsString()
  @MaxLength(100)
  ward!: string

  @ApiProperty({ example: 2, minimum: 1, maximum: 5 })
  @IsInt()
  @Min(1)
  @Max(5)
  bedrooms!: number

  @ApiProperty({ example: false, description: 'Cần phòng gym' })
  @IsBoolean()
  needsGym!: boolean

  @ApiProperty({ example: true, description: 'Cần chỗ đỗ xe' })
  @IsBoolean()
  needsParking!: boolean
}

/** Nhu cầu thuê đã lưu, kèm thời điểm lưu gần nhất. */
export class RentalNeedsDto extends UpdateRentalNeedsDto {
  @ApiProperty({ example: '2026-12-13T08:00:00.000Z' })
  updatedAt!: string
}
