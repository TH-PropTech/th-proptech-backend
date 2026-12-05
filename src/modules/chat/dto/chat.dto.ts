import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import {
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator'
import { MAX_CHAT_MESSAGE_LENGTH } from '../schemas/conversation.schema'

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value

export class OpenConversationDto {
  @ApiProperty()
  @IsMongoId()
  apartmentId!: string
}

export class SendChatMessageDto {
  @ApiProperty({ minLength: 1, maxLength: MAX_CHAT_MESSAGE_LENGTH })
  @Transform(trim)
  @IsString()
  @Length(1, MAX_CHAT_MESSAGE_LENGTH, {
    message: `Tin nhắn cần từ 1 đến ${MAX_CHAT_MESSAGE_LENGTH} ký tự.`,
  })
  content!: string

  @ApiProperty({ description: 'Mã client tự sinh (UUID) để chống gửi trùng' })
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{8,64}$/)
  clientMessageId!: string
}

export class ChatMessagesQueryDto {
  @ApiPropertyOptional({ description: 'Lấy các tin cũ hơn mã tin này' })
  @IsOptional()
  @IsMongoId()
  before?: string

  @ApiPropertyOptional({
    description: 'Lấy bù các tin mới hơn mã tin này (sau khi kết nối lại)',
  })
  @IsOptional()
  @IsMongoId()
  after?: string

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number
}

export class ChatMessageDto {
  @ApiProperty() id!: string
  @ApiProperty() conversationId!: string
  @ApiProperty() senderId!: string
  @ApiProperty() content!: string
  @ApiProperty() clientMessageId!: string
  @ApiProperty() createdAt!: string
}

export class ConversationLastMessageDto {
  @ApiProperty() content!: string
  @ApiProperty() senderId!: string
  @ApiProperty() createdAt!: string
}

export class ConversationSummaryDto {
  @ApiProperty() id!: string
  @ApiProperty() apartmentId!: string
  @ApiProperty() apartmentTitle!: string
  @ApiProperty({ nullable: true, type: String }) apartmentImage!: string | null
  @ApiProperty() otherUserId!: string
  @ApiProperty() otherUserName!: string
  @ApiProperty({ enum: ['tenant', 'landlord'] }) myRole!: 'tenant' | 'landlord'
  @ApiProperty({ type: ConversationLastMessageDto, nullable: true })
  lastMessage!: ConversationLastMessageDto | null
  @ApiProperty() unreadCount!: number
  @ApiProperty() updatedAt!: string
}
