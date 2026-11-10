import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator'
import type {
  TerminationMode,
  TerminationRequestStatus,
  TerminationResponse,
} from '../schemas/contract-termination-request.schema'
import type {
  TerminationGroundCode,
  TerminationPartyRole,
} from '../legal/termination-grounds'

export class CreateTerminationRequestDto {
  @ApiProperty({
    enum: ['agreement', 'unilateral'],
    description: 'Hình thức chấm dứt: thỏa thuận hoặc đơn phương',
  })
  @IsIn(['agreement', 'unilateral'])
  mode!: TerminationMode

  @ApiProperty({
    example: 'LNO_172_3_A',
    description: 'Mã căn cứ chấm dứt hợp đồng',
  })
  @IsString()
  @IsNotEmpty()
  groundCode!: TerminationGroundCode

  @ApiProperty({
    example: 'Bên cho thuê không sửa chữa hư hỏng nặng...',
    description: 'Lý do chấm dứt (tối đa 2000 ký tự)',
    maxLength: 2000,
  })
  @IsString()
  @MaxLength(2000)
  reason!: string

  @ApiProperty({
    example: '2026-12-15T00:00:00.000Z',
    description: 'Ngày có hiệu lực (ISO 8601, 00:00 Asia/Ho_Chi_Minh)',
  })
  @IsISO8601()
  effectiveDate!: string

  @ApiPropertyOptional({
    type: [String],
    description: 'Danh sách mã tệp đính kèm (media keys)',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  attachments?: string[]

  @ApiProperty({
    example: 'term-req-uuid-1',
    description: 'Khóa chống trùng lặp (idempotency key)',
  })
  @IsString()
  @IsNotEmpty()
  idempotencyKey!: string

  @ApiProperty({
    example: true,
    description:
      'Người gửi ký xác nhận gửi thông báo/đề nghị (bắt buộc là true). Hệ thống ghi chữ ký gắn với mã xác thực nội dung PDF.',
  })
  @IsOptional()
  @IsBoolean()
  confirmSignature?: boolean
}

export class AcceptTerminationDto {
  @ApiProperty({
    example: 'a'.repeat(64),
    description: 'Mã băm chữ ký / xác nhận điện tử khớp với documentHash',
  })
  @IsString()
  @IsNotEmpty()
  signatureHash!: string
}

export class RejectTerminationDto {
  @ApiPropertyOptional({
    example: 'Không đồng ý ngày hiệu lực này',
    description: 'Lý do từ chối (tối đa 2000 ký tự)',
    maxLength: 2000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string
}

export class ObjectionTerminationDto {
  @ApiProperty({
    example: 'Phản đối lý do đơn phương; yêu cầu bồi thường cọc',
    description: 'Lý do phản đối thông báo đơn phương (tối đa 2000 ký tự)',
    maxLength: 2000,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  note!: string
}

export class TerminationGroundDto {
  @ApiProperty({ example: 'LNO_172_3_A' })
  code!: string

  @ApiProperty({ example: 'Điểm a khoản 3 Điều 172 Luật Nhà ở 2023' })
  citation!: string

  @ApiProperty({
    example: 'Bên cho thuê không sửa chữa nhà ở khi có hư hỏng nặng',
  })
  description!: string
}

export class ContractTerminationRequestDto {
  @ApiProperty()
  id!: string

  @ApiProperty()
  contractId!: string

  @ApiProperty({ enum: ['agreement', 'unilateral'] })
  mode!: TerminationMode

  @ApiProperty({ enum: ['tenant', 'landlord'] })
  initiatorRole!: TerminationPartyRole

  @ApiProperty()
  initiatorId!: string

  @ApiProperty()
  counterpartyId!: string

  @ApiProperty()
  groundCode!: TerminationGroundCode

  @ApiProperty()
  reason!: string

  @ApiPropertyOptional({ type: [String], nullable: true })
  attachments?: string[] | null

  @ApiProperty()
  effectiveDate!: string

  @ApiPropertyOptional({ nullable: true })
  noticeDaysApplied?: number | null

  @ApiProperty({
    enum: [
      'pending-counterparty',
      'accepted',
      'rejected',
      'cancelled',
      'delivered',
      'effective',
    ],
  })
  status!: TerminationRequestStatus

  @ApiPropertyOptional({ nullable: true })
  deliveredAt?: string | null

  @ApiPropertyOptional({ nullable: true })
  response?: TerminationResponse | null

  @ApiProperty()
  idempotencyKey!: string

  @ApiProperty()
  documentHash!: string

  @ApiProperty()
  createdAt!: string

  @ApiProperty()
  updatedAt!: string
}
