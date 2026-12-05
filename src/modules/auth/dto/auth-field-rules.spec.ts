import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'
import { SignupDto } from '../services/signup.service'
import {
  RequestSignupOtpDto,
  ResetPasswordDto,
} from '../controllers/auth.controller'

const validSignup = {
  email: 'khach@example.com',
  phone: '0912345678',
  password: 'MatKhau123',
  fullName: 'Nguyễn Văn A',
  otp: '123456',
}

const errorsOf = async (
  cls: new () => object,
  body: Record<string, unknown>
): Promise<string[]> =>
  (await validate(plainToInstance(cls, body))).map(e => e.property).sort()

describe('Kiểm tra dữ liệu đăng ký ở Backend', () => {
  it('chấp nhận dữ liệu hợp lệ và chuẩn hóa SĐT, họ tên, email', async () => {
    const dto = plainToInstance(SignupDto, {
      ...validSignup,
      phone: '0912 345 678',
      fullName: '  Nguyễn Văn A ',
      email: ' khach@example.com ',
    })
    expect(await validate(dto)).toHaveLength(0)
    expect(dto.phone).toBe('0912345678')
    expect(dto.fullName).toBe('Nguyễn Văn A')
    expect(dto.email).toBe('khach@example.com')
  })

  it.each([
    ['ngắn hơn 8 ký tự', 'Ab1'],
    ['thiếu chữ hoa', 'matkhau123'],
    ['thiếu chữ số', 'MatKhauManh'],
  ])('từ chối mật khẩu %s', async (_label, password) => {
    expect(await errorsOf(SignupDto, { ...validSignup, password })).toEqual([
      'password',
    ])
  })

  it('từ chối SĐT sai định dạng, họ tên 1 ký tự, OTP không phải 6 chữ số', async () => {
    expect(
      await errorsOf(SignupDto, {
        ...validSignup,
        phone: '0212345678',
        fullName: ' A ',
        otp: '12ab',
      })
    ).toEqual(['fullName', 'otp', 'phone'])
  })

  it('bước xin OTP dùng cùng quy tắc SĐT với bước đăng ký', async () => {
    expect(
      await errorsOf(RequestSignupOtpDto, {
        email: 'khach@example.com',
        phone: '12345',
      })
    ).toEqual(['phone'])
    const dto = plainToInstance(RequestSignupOtpDto, {
      email: 'khach@example.com',
      phone: '+84 912.345.678',
    })
    expect(await validate(dto)).toHaveLength(0)
    expect(dto.phone).toBe('+84912345678')
  })

  it('đặt lại mật khẩu áp cùng chính sách mật khẩu với đăng ký', async () => {
    expect(
      await errorsOf(ResetPasswordDto, {
        email: 'khach@example.com',
        otp: '123456',
        newPassword: 'yeu',
      })
    ).toEqual(['newPassword'])
  })
})
