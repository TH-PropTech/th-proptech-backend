import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { ObjectId } from 'mongodb'
import { MongoRepository } from 'typeorm'
import {
  REALTIME_PUBLISHER,
  type RealtimePublisher,
} from '../../notifications/gateways/notifications.publisher'
import { NotificationsService } from '../../notifications/services/notifications.service'
import { PushService } from '../../notifications/services/push.service'
import { Apartment } from '../../properties/schemas/apartment.schema'
import { User } from '../../users/schemas/user.schema'
import type {
  ChatMessageDto,
  ChatMessagesQueryDto,
  ConversationSummaryDto,
  SendChatMessageDto,
} from '../dto/chat.dto'
import {
  Conversation,
  MAX_CONVERSATION_MESSAGES,
  type ChatMessageEntry,
} from '../schemas/conversation.schema'

const DEFAULT_PAGE_SIZE = 30
const CATCH_UP_LIMIT = 200
const DUPLICATE_KEY = 11000

type ConversationRow = Pick<
  Conversation,
  '_id' | 'tenantId' | 'landlordId' | 'apartmentTitle'
>

/**
 * Nhắn tin một-một: ghi bằng REST (response 201 là ack), socket chỉ báo tin mới qua
 * `RealtimePublisher`. Người nhận không có kết nối mở thì nhận push Expo.
 */
@Injectable()
export class ConversationsService {
  private readonly logger = new Logger(ConversationsService.name)

  constructor(
    @InjectRepository(Conversation)
    private readonly conversations: MongoRepository<Conversation>,
    @InjectRepository(Apartment)
    private readonly apartments: MongoRepository<Apartment>,
    @InjectRepository(User)
    private readonly users: MongoRepository<User>,
    @Inject(REALTIME_PUBLISHER)
    private readonly realtime: RealtimePublisher,
    private readonly pushService: PushService,
    private readonly notificationsService: NotificationsService
  ) {}

  async open(
    apartmentId: string,
    userId: string
  ): Promise<ConversationSummaryDto> {
    const apartment = await this.apartments.findOne({
      where: { _id: toObjectId(apartmentId, 'APARTMENT_NOT_FOUND') },
    })
    if (!apartment) throw new NotFoundException('APARTMENT_NOT_FOUND')
    if (apartment.landlordId === userId) {
      throw new BadRequestException('CHAT_CANNOT_MESSAGE_OWN_LISTING')
    }

    const key = {
      tenantId: userId,
      landlordId: apartment.landlordId,
      apartmentId,
    }
    const existing = await this.conversations.findOne({ where: key })
    if (existing) return toSummary(existing, userId)

    const [tenantName, landlordName] = await Promise.all([
      this.nameOf(userId),
      this.nameOf(apartment.landlordId),
    ])
    const now = new Date()
    const doc = {
      _id: new ObjectId(),
      ...key,
      apartmentTitle: apartment.title,
      apartmentImage: apartment.gallery?.[0] ?? null,
      tenantName,
      landlordName,
      unread: { [userId]: 0, [apartment.landlordId]: 0 },
      lastMessage: null,
      messages: [],
      createdAt: now,
      updatedAt: now,
    }
    try {
      await this.conversations.insertOne(doc)
      return toSummary(doc, userId)
    } catch (error: unknown) {
      // Hai lần bấm đồng thời: chỉ mục unique giữ một bản, trả bản đã có.
      if ((error as { code?: number }).code !== DUPLICATE_KEY) throw error
      const created = await this.conversations.findOne({ where: key })
      if (!created) throw error
      return toSummary(created, userId)
    }
  }

  async list(userId: string): Promise<ConversationSummaryDto[]> {
    const rows = await this.conversations.find({
      where: { $or: [{ tenantId: userId }, { landlordId: userId }] },
      order: { updatedAt: 'DESC' },
    })
    return rows.map(row => toSummary(row, userId))
  }

  async messages(
    conversationId: string,
    query: ChatMessagesQueryDto,
    userId: string
  ): Promise<ChatMessageDto[]> {
    const conversation = await this.loadForMember(conversationId, userId)
    const items = await this.loadMessages(conversation._id, query)
    return items.map(item => toMessageDto(conversationId, item))
  }

  async send(
    conversationId: string,
    input: SendChatMessageDto,
    userId: string
  ): Promise<ChatMessageDto> {
    const conversation = await this.loadForMember(conversationId, userId)
    const recipientId = otherParty(conversation, userId)
    const entry: ChatMessageEntry = {
      _id: new ObjectId(),
      senderId: userId,
      content: input.content,
      clientMessageId: input.clientMessageId,
      createdAt: new Date(),
    }

    const result = await this.conversations.updateOne(
      {
        _id: conversation._id,
        'messages.clientMessageId': { $ne: input.clientMessageId },
        [`messages.${MAX_CONVERSATION_MESSAGES - 1}`]: { $exists: false },
      },
      {
        $push: { messages: entry },
        $set: {
          lastMessage: {
            content: entry.content,
            senderId: userId,
            createdAt: entry.createdAt,
          },
          updatedAt: entry.createdAt,
        },
        $inc: { [`unread.${recipientId}`]: 1 },
      } as never
    )
    if (result.matchedCount === 0) {
      const sent = await this.findByClientId(
        conversation._id,
        input.clientMessageId
      )
      if (sent) return toMessageDto(conversationId, sent)
      throw new ConflictException('CHAT_CONVERSATION_FULL')
    }

    const message = toMessageDto(conversationId, entry)
    this.realtime.pushToUsers([userId, recipientId], 'chat:message', {
      conversationId,
      message,
    })
    await this.pushIfOffline(recipientId, conversation, entry)
    return message
  }

  async markRead(conversationId: string, userId: string): Promise<void> {
    const conversation = await this.loadForMember(conversationId, userId)
    await this.conversations.updateOne(
      { _id: conversation._id },
      { $set: { [`unread.${userId}`]: 0 } }
    )
    this.realtime.pushToUsers([otherParty(conversation, userId)], 'chat:read', {
      conversationId,
      userId,
    })
  }

  private async loadForMember(
    conversationId: string,
    userId: string
  ): Promise<ConversationRow> {
    const conversation = await this.conversations.findOne({
      where: { _id: toObjectId(conversationId, 'CONVERSATION_NOT_FOUND') },
    })
    if (!conversation) throw new NotFoundException('CONVERSATION_NOT_FOUND')
    if (
      conversation.tenantId !== userId &&
      conversation.landlordId !== userId
    ) {
      throw new ForbiddenException('CHAT_NOT_A_MEMBER')
    }
    return conversation
  }

  /** Đọc thô vì entity bỏ `messages` khi nạp; lọc và cắt trang trong Mongo. */
  private async loadMessages(
    conversationId: ObjectId,
    query: ChatMessagesQueryDto
  ): Promise<ChatMessageEntry[]> {
    const cursor = query.after ?? query.before
    const condition = cursor
      ? {
          [query.after ? '$gt' : '$lt']: ['$$m._id', new ObjectId(cursor)],
        }
      : true
    const sliced = query.after
      ? { $slice: ['$filtered', CATCH_UP_LIMIT] }
      : { $slice: ['$filtered', -(query.limit ?? DEFAULT_PAGE_SIZE)] }
    const rows = (await this.conversations
      .aggregate([
        { $match: { _id: conversationId } },
        {
          $project: {
            filtered: {
              $filter: {
                input: { $ifNull: ['$messages', []] },
                as: 'm',
                cond: condition,
              },
            },
          },
        },
        { $project: { messages: sliced } },
      ])
      .toArray()) as Array<{ messages?: ChatMessageEntry[] }>
    return rows[0]?.messages ?? []
  }

  private async findByClientId(
    conversationId: ObjectId,
    clientMessageId: string
  ): Promise<ChatMessageEntry | null> {
    const rows = (await this.conversations
      .aggregate([
        { $match: { _id: conversationId } },
        {
          $project: {
            messages: {
              $filter: {
                input: { $ifNull: ['$messages', []] },
                as: 'm',
                cond: { $eq: ['$$m.clientMessageId', clientMessageId] },
              },
            },
          },
        },
      ])
      .toArray()) as Array<{ messages?: ChatMessageEntry[] }>
    return rows[0]?.messages?.[0] ?? null
  }

  private async pushIfOffline(
    recipientId: string,
    conversation: ConversationRow,
    entry: ChatMessageEntry
  ): Promise<void> {
    if (this.realtime.isOnline(recipientId)) return
    try {
      if (
        !(await this.notificationsService.isPushNotificationEnabled(
          recipientId
        ))
      ) {
        return
      }
      await this.pushService.sendToUser(recipientId, {
        title: `Tin nhắn mới: ${conversation.apartmentTitle}`,
        body: truncate(entry.content),
        data: {
          type: 'chat',
          conversationId: conversation._id.toHexString(),
        },
      })
    } catch (error: unknown) {
      this.logger.warn(
        `Chat push failed: ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }

  private async nameOf(userId: string): Promise<string> {
    const user = ObjectId.isValid(userId)
      ? await this.users.findOne({ where: { _id: new ObjectId(userId) } })
      : null
    return user?.fullName?.trim() || 'Người dùng'
  }
}

function toObjectId(id: string, notFoundCode: string): ObjectId {
  if (!ObjectId.isValid(id)) throw new NotFoundException(notFoundCode)
  return new ObjectId(id)
}

function otherParty(conversation: ConversationRow, userId: string): string {
  return conversation.tenantId === userId
    ? conversation.landlordId
    : conversation.tenantId
}

function truncate(text: string, max = 120): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function toMessageDto(
  conversationId: string,
  entry: ChatMessageEntry
): ChatMessageDto {
  return {
    id: entry._id.toHexString(),
    conversationId,
    senderId: entry.senderId,
    content: entry.content,
    clientMessageId: entry.clientMessageId,
    createdAt: new Date(entry.createdAt).toISOString(),
  }
}

function toSummary(
  conversation: Conversation,
  userId: string
): ConversationSummaryDto {
  const isTenant = conversation.tenantId === userId
  const last = conversation.lastMessage
  return {
    id: conversation._id.toHexString(),
    apartmentId: conversation.apartmentId,
    apartmentTitle: conversation.apartmentTitle,
    apartmentImage: conversation.apartmentImage ?? null,
    otherUserId: isTenant ? conversation.landlordId : conversation.tenantId,
    otherUserName: isTenant
      ? conversation.landlordName
      : conversation.tenantName,
    myRole: isTenant ? 'tenant' : 'landlord',
    lastMessage: last
      ? {
          content: last.content,
          senderId: last.senderId,
          createdAt: new Date(last.createdAt).toISOString(),
        }
      : null,
    unreadCount: conversation.unread?.[userId] ?? 0,
    updatedAt: new Date(conversation.updatedAt).toISOString(),
  }
}
