import {
  AfterLoad,
  Column,
  CreateDateColumn,
  Entity,
  ObjectId,
  ObjectIdColumn,
  UpdateDateColumn,
} from 'typeorm'

/** Trần số tin nhúng mỗi hội thoại. Vượt trần thì trả 409, không cắt tin cũ. */
export const MAX_CONVERSATION_MESSAGES = 2000
export const MAX_CHAT_MESSAGE_LENGTH = 2000

export interface ChatMessageEntry {
  _id: ObjectId
  senderId: string
  content: string
  /** Mã client tự sinh để gửi lại không tạo tin trùng. */
  clientMessageId: string
  createdAt: Date
}

export interface ConversationLastMessage {
  content: string
  senderId: string
  createdAt: Date
}

/**
 * Hội thoại một-một giữa người hỏi (`tenantId`) và chủ nhà về một căn hộ.
 * Tin nhắn nhúng `messages[]`, chỉ ghi bằng `updateOne` (`$push` có điều kiện trần
 * và không trùng `clientMessageId`); `stripMessages` bỏ mảng khỏi entity vừa nạp.
 */
@Entity('conversations')
export class Conversation {
  @ObjectIdColumn()
  _id!: ObjectId

  @Column()
  apartmentId!: string

  @Column()
  apartmentTitle!: string

  @Column({ nullable: true })
  apartmentImage!: string | null

  @Column()
  tenantId!: string

  @Column()
  tenantName!: string

  @Column()
  landlordId!: string

  @Column()
  landlordName!: string

  /** Số tin chưa đọc theo userId. */
  @Column()
  unread!: Record<string, number>

  @Column({ nullable: true })
  lastMessage!: ConversationLastMessage | null

  @Column('array', { nullable: true })
  messages?: ChatMessageEntry[]

  @CreateDateColumn()
  createdAt!: Date

  @UpdateDateColumn()
  updatedAt!: Date

  @AfterLoad()
  stripMessages?(): void {
    delete this.messages
  }
}
