import { ApiProperty } from '@nestjs/swagger'
import { IsIn } from 'class-validator'
import { UserStatus } from '../schemas/user.schema'

export class UpdateUserStatusDto {
  @ApiProperty({
    description: 'Trạng thái hoạt động của tài khoản',
    enum: [UserStatus.ACTIVE, UserStatus.SUSPENDED],
    example: UserStatus.ACTIVE,
  })
  @IsIn([UserStatus.ACTIVE, UserStatus.SUSPENDED], {
    message: 'Trạng thái chỉ có thể là active hoặc suspended',
  })
  status!: UserStatus.ACTIVE | UserStatus.SUSPENDED
}
