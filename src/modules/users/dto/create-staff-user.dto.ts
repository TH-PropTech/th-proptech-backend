import { ApiProperty } from '@nestjs/swagger'
import { IsEmail, IsNotEmpty, IsString, MinLength } from 'class-validator'

export class CreateStaffUserDto {
  @ApiProperty({
    description: 'Họ và tên nhân viên',
    example: 'Nguyễn Văn Nhân Viên',
  })
  @IsString({ message: 'Họ tên phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Họ tên không được để trống' })
  fullName!: string

  @ApiProperty({
    description: 'Email nhân viên',
    example: 'staff@thproptech.vn',
  })
  @IsEmail({}, { message: 'Email không hợp lệ' })
  email!: string

  @ApiProperty({
    description: 'Số điện thoại nhân viên',
    example: '0901234567',
  })
  @IsString({ message: 'Số điện thoại phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Số điện thoại không được để trống' })
  phone!: string

  @ApiProperty({
    description: 'Mật khẩu khởi tạo ban đầu (tối thiểu 8 ký tự)',
    example: 'Staff@123456',
  })
  @IsString({ message: 'Mật khẩu phải là chuỗi ký tự' })
  @MinLength(8, { message: 'Mật khẩu phải có ít nhất 8 ký tự' })
  password!: string
}
