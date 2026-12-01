import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator'

export class ConsentDepositAgreementDto {
  @IsInt()
  @Min(0)
  expectedRevision!: number

  @IsString()
  @IsNotEmpty()
  expectedContentHash!: string
}

export class ConfirmDepositPaymentDto {
  @IsString()
  @IsNotEmpty()
  note!: string
}

export class CancelDepositAgreementDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string
}
