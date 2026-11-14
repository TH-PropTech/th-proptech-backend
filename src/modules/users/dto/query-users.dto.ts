import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsOptional, IsString, IsIn } from 'class-validator'
import { Type } from 'class-transformer'
import { UserStatus } from '../schemas/user.schema'

export class QueryUsersDto {
  @ApiPropertyOptional({
    description: 'Tìm kiếm theo họ tên, email hoặc số điện thoại',
  })
  @IsOptional()
  @IsString()
  search?: string

  @ApiPropertyOptional({
    description: 'Lọc theo nhóm vai trò',
    enum: ['all', 'customer', 'staff', 'admin'],
  })
  @IsOptional()
  @IsString()
  role?: string

  @ApiPropertyOptional({
    description: 'Lọc theo trạng thái tài khoản',
    enum: ['all', UserStatus.ACTIVE, UserStatus.SUSPENDED, UserStatus.INACTIVE],
  })
  @IsOptional()
  @IsIn(['all', UserStatus.ACTIVE, UserStatus.SUSPENDED, UserStatus.INACTIVE])
  status?: string

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @Type(() => Number)
  @IsOptional()
  page?: number = 1

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @Type(() => Number)
  @IsOptional()
  limit?: number = 20
}
