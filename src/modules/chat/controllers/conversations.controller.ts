import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common'
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger'
import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard'
import type { UserPayload } from '../../auth/interfaces/auth.interface'
import {
  ChatMessageDto,
  ChatMessagesQueryDto,
  ConversationSummaryDto,
  OpenConversationDto,
  SendChatMessageDto,
} from '../dto/chat.dto'
import { ConversationsService } from '../services/conversations.service'

@ApiTags('conversations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('conversations')
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Post()
  @ApiOperation({
    summary: 'Mở (hoặc lấy lại) hội thoại với chủ nhà của căn hộ',
  })
  @ApiCreatedResponse({ type: ConversationSummaryDto })
  open(
    @Body() dto: OpenConversationDto,
    @CurrentUser() user: UserPayload
  ): Promise<ConversationSummaryDto> {
    return this.conversations.open(dto.apartmentId, userIdOf(user))
  }

  @Get()
  @ApiOperation({ summary: 'Danh sách hội thoại của tôi, mới nhất trước' })
  @ApiOkResponse({ type: [ConversationSummaryDto] })
  list(@CurrentUser() user: UserPayload): Promise<ConversationSummaryDto[]> {
    return this.conversations.list(userIdOf(user))
  }

  @Get(':id/messages')
  @ApiOperation({
    summary: 'Tin nhắn theo trang (before) hoặc lấy bù sau kết nối lại (after)',
  })
  @ApiOkResponse({ type: [ChatMessageDto] })
  messages(
    @Param('id') id: string,
    @Query() query: ChatMessagesQueryDto,
    @CurrentUser() user: UserPayload
  ): Promise<ChatMessageDto[]> {
    return this.conversations.messages(id, query, userIdOf(user))
  }

  @Post(':id/messages')
  @ApiOperation({
    summary: 'Gửi tin; gửi lại cùng clientMessageId không tạo trùng',
  })
  @ApiCreatedResponse({ type: ChatMessageDto })
  send(
    @Param('id') id: string,
    @Body() dto: SendChatMessageDto,
    @CurrentUser() user: UserPayload
  ): Promise<ChatMessageDto> {
    return this.conversations.send(id, dto, userIdOf(user))
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Đánh dấu đã đọc hội thoại' })
  @ApiOkResponse({ description: '{ conversationId, unreadCount: 0 }' })
  async markRead(
    @Param('id') id: string,
    @CurrentUser() user: UserPayload
  ): Promise<{ conversationId: string; unreadCount: number }> {
    // Trả JSON (không 204) để client web/mobile parse được như mọi endpoint khác.
    await this.conversations.markRead(id, userIdOf(user))
    return { conversationId: id, unreadCount: 0 }
  }
}

function userIdOf(user: UserPayload): string {
  return user._id ?? ''
}
