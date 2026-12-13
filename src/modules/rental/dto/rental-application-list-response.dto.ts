import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import type { Contract } from '../../contracts/schemas/contract.schema'
import { RentalApplication } from '../schemas/rental-application.schema'

const CONTRACT_HANDOFF_STATES = [
  'pending',
  'provisioning',
  'ready',
  'failed',
  'rejected',
] as const

const CONTRACT_STATUS_VALUES = [
  'draft',
  'deposit-pending',
  'deposit-paid',
  'awaiting-signature',
  'fully-signed-pending-deposit',
  'active',
  'terminated',
  'cancelled',
  'completed',
] as const

export class ContractHandoffDto {
  @ApiProperty({ enum: CONTRACT_HANDOFF_STATES })
  state!: (typeof CONTRACT_HANDOFF_STATES)[number]

  @ApiProperty({ type: String, nullable: true })
  contractId!: string | null

  @ApiProperty({ type: String, nullable: true })
  href!: string | null

  @ApiProperty({ type: String, nullable: true })
  reasonCode!: string | null

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    enum: CONTRACT_STATUS_VALUES,
  })
  contractStatus?: Contract['status'] | null

  @ApiPropertyOptional({ type: Boolean, nullable: true })
  signedByTenant?: boolean | null
}

export class RentalApplicationListItemDto extends RentalApplication {
  @ApiPropertyOptional({ type: ContractHandoffDto })
  declare contractHandoff?: ContractHandoffDto

  @ApiPropertyOptional({ type: String, nullable: true })
  declare apartmentTitle?: string | null

  @ApiPropertyOptional({ type: String, nullable: true })
  declare apartmentThumbnail?: string | null
}

export class ReceivedRentalApplicationItemDto extends RentalApplicationListItemDto {
  @ApiProperty({ type: String, nullable: true })
  tenantName!: string | null

  @ApiProperty({ type: String, nullable: true })
  tenantKycStatus!: string | null
}

export class RentalApplicationListResponseDto {
  @ApiProperty({ type: [RentalApplicationListItemDto] })
  items!: RentalApplicationListItemDto[]

  @ApiProperty()
  total!: number

  @ApiProperty()
  page!: number

  @ApiProperty()
  limit!: number

  @ApiProperty()
  totalPages!: number
}

export class ReceivedRentalApplicationListResponseDto {
  @ApiProperty({ type: [ReceivedRentalApplicationItemDto] })
  items!: ReceivedRentalApplicationItemDto[]

  @ApiProperty()
  total!: number

  @ApiProperty()
  page!: number

  @ApiProperty()
  limit!: number

  @ApiProperty()
  totalPages!: number
}
