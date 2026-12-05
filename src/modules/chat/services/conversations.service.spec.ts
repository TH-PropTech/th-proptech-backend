/* eslint-disable @typescript-eslint/explicit-function-return-type -- fixture factories trong test */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common'
import { ObjectId } from 'mongodb'
import { ConversationsService } from './conversations.service'

const TENANT = new ObjectId().toHexString()
const LANDLORD = new ObjectId().toHexString()
const APARTMENT_ID = new ObjectId()
const CONVERSATION_ID = new ObjectId()

const conversation = () => ({
  _id: CONVERSATION_ID,
  apartmentId: APARTMENT_ID.toHexString(),
  apartmentTitle: 'Căn hộ Q7',
  apartmentImage: null,
  tenantId: TENANT,
  tenantName: 'Khách A',
  landlordId: LANDLORD,
  landlordName: 'Chủ B',
  unread: { [TENANT]: 0, [LANDLORD]: 2 },
  lastMessage: null,
  createdAt: new Date(),
  updatedAt: new Date(),
})

function setup(
  opts: {
    existing?: unknown
    matchedCount?: number
    aggregateRows?: unknown[]
    online?: boolean
  } = {}
) {
  const conversations = {
    findOne: jest.fn(() =>
      Promise.resolve('existing' in opts ? opts.existing : conversation())
    ),
    find: jest.fn(() => Promise.resolve([conversation()])),
    insertOne: jest.fn(() => Promise.resolve()),
    updateOne: jest.fn(() =>
      Promise.resolve({ matchedCount: opts.matchedCount ?? 1 })
    ),
    aggregate: jest.fn(() => ({
      toArray: () => Promise.resolve(opts.aggregateRows ?? []),
    })),
  }
  const apartments = {
    findOne: jest.fn(() =>
      Promise.resolve({
        _id: APARTMENT_ID,
        title: 'Căn hộ Q7',
        gallery: ['https://cdn/1.jpg'],
        landlordId: LANDLORD,
      })
    ),
  }
  const users = {
    findOne: jest.fn(() => Promise.resolve({ fullName: 'Tên' })),
  }
  const realtime = {
    pushToUsers: jest.fn(),
    isOnline: jest.fn(() => opts.online ?? true),
  }
  const push = { sendToUser: jest.fn(() => Promise.resolve()) }
  const notifications = {
    isPushNotificationEnabled: jest.fn(() => Promise.resolve(true)),
  }
  const service = new ConversationsService(
    conversations as never,
    apartments as never,
    users as never,
    realtime,
    push as never,
    notifications as never
  )
  return { service, conversations, realtime, push }
}

const message = {
  content: 'Căn còn trống không ạ?',
  clientMessageId: 'client-123',
}

describe('ConversationsService', () => {
  describe('open', () => {
    it('lần đầu tạo hội thoại với chủ nhà của căn hộ', async () => {
      const { service, conversations } = setup({ existing: null })
      const summary = await service.open(APARTMENT_ID.toHexString(), TENANT)
      expect(conversations.insertOne).toHaveBeenCalledTimes(1)
      expect(summary).toMatchObject({
        otherUserId: LANDLORD,
        myRole: 'tenant',
        apartmentImage: 'https://cdn/1.jpg',
      })
    })

    it('mở lại trả hội thoại cũ, không tạo mới', async () => {
      const { service, conversations } = setup()
      const summary = await service.open(APARTMENT_ID.toHexString(), TENANT)
      expect(conversations.insertOne).not.toHaveBeenCalled()
      expect(summary.id).toBe(CONVERSATION_ID.toHexString())
    })

    it('trùng khóa khi tạo đồng thời: trả bản đã có', async () => {
      const { service, conversations } = setup({ existing: null })
      conversations.insertOne.mockRejectedValueOnce({ code: 11000 })
      conversations.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(conversation())
      const summary = await service.open(APARTMENT_ID.toHexString(), TENANT)
      expect(summary.id).toBe(CONVERSATION_ID.toHexString())
    })

    it('chủ nhà tự nhắn căn hộ của mình: 400', async () => {
      await expect(
        setup().service.open(APARTMENT_ID.toHexString(), LANDLORD)
      ).rejects.toBeInstanceOf(BadRequestException)
    })
  })

  describe('send', () => {
    it('lưu tin, tăng chưa đọc của bên kia và đẩy chat:message cho cả hai', async () => {
      const { service, conversations, realtime } = setup()
      const sent = await service.send(
        CONVERSATION_ID.toHexString(),
        message,
        TENANT
      )
      const [filter, update] = conversations.updateOne.mock
        .calls[0] as unknown as [
        Record<string, unknown>,
        { $inc: Record<string, number> },
      ]
      expect(filter['messages.clientMessageId']).toEqual({ $ne: 'client-123' })
      expect(filter['messages.1999']).toEqual({ $exists: false })
      expect(update.$inc).toEqual({ [`unread.${LANDLORD}`]: 1 })
      expect(realtime.pushToUsers).toHaveBeenCalledWith(
        [TENANT, LANDLORD],
        'chat:message',
        { conversationId: CONVERSATION_ID.toHexString(), message: sent }
      )
    })

    it('gửi lại cùng clientMessageId: trả tin đã lưu, không đẩy lại', async () => {
      const stored = {
        _id: new ObjectId(),
        senderId: TENANT,
        content: message.content,
        clientMessageId: 'client-123',
        createdAt: new Date(),
      }
      const { service, realtime } = setup({
        matchedCount: 0,
        aggregateRows: [{ messages: [stored] }],
      })
      const sent = await service.send(
        CONVERSATION_ID.toHexString(),
        message,
        TENANT
      )
      expect(sent.id).toBe(stored._id.toHexString())
      expect(realtime.pushToUsers).not.toHaveBeenCalled()
    })

    it('hội thoại đầy: 409', async () => {
      await expect(
        setup({
          matchedCount: 0,
          aggregateRows: [{ messages: [] }],
        }).service.send(CONVERSATION_ID.toHexString(), message, TENANT)
      ).rejects.toBeInstanceOf(ConflictException)
    })

    it('người ngoài hội thoại: 403', async () => {
      await expect(
        setup().service.send(
          CONVERSATION_ID.toHexString(),
          message,
          new ObjectId().toHexString()
        )
      ).rejects.toBeInstanceOf(ForbiddenException)
    })

    it('người nhận offline: gửi push Expo', async () => {
      const { service, push } = setup({ online: false })
      await service.send(CONVERSATION_ID.toHexString(), message, TENANT)
      expect(push.sendToUser).toHaveBeenCalledWith(
        LANDLORD,
        expect.objectContaining({
          data: { type: 'chat', conversationId: CONVERSATION_ID.toHexString() },
        })
      )
    })

    it('người nhận online: không gửi push', async () => {
      const { service, push } = setup({ online: true })
      await service.send(CONVERSATION_ID.toHexString(), message, TENANT)
      expect(push.sendToUser).not.toHaveBeenCalled()
    })
  })

  it('list trả số chưa đọc của chính người xem', async () => {
    const [summary] = await setup().service.list(LANDLORD)
    expect(summary).toMatchObject({
      unreadCount: 2,
      myRole: 'landlord',
      otherUserName: 'Khách A',
    })
  })

  it('markRead đặt chưa đọc về 0 và báo bên kia', async () => {
    const { service, conversations, realtime } = setup()
    await service.markRead(CONVERSATION_ID.toHexString(), LANDLORD)
    expect(conversations.updateOne).toHaveBeenCalledWith(
      { _id: CONVERSATION_ID },
      { $set: { [`unread.${LANDLORD}`]: 0 } }
    )
    expect(realtime.pushToUsers).toHaveBeenCalledWith([TENANT], 'chat:read', {
      conversationId: CONVERSATION_ID.toHexString(),
      userId: LANDLORD,
    })
  })

  it('lấy bù after: lọc $gt theo mã tin', async () => {
    const after = new ObjectId()
    const { service, conversations } = setup({
      aggregateRows: [{ messages: [] }],
    })
    await service.messages(
      CONVERSATION_ID.toHexString(),
      { after: after.toHexString() },
      TENANT
    )
    const pipeline = JSON.stringify(conversations.aggregate.mock.calls[0])
    expect(pipeline).toContain('$gt')
    expect(pipeline).toContain(after.toHexString())
  })
})
