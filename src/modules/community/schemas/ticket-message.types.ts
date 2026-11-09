import type { ObjectId } from 'typeorm'

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-TKT: tin nhắn nay nhúng trong `SupportTicket.messages[]`.
 * Giữ lại để migration 008 đọc collection `ticket_messages` và làm kiểu trả về API.
 */
export class TicketMessage {
  _id!: ObjectId

  ticketId!: string

  senderId!: string

  senderRole!: string

  content!: string

  attachmentUrls!: string[]

  isInternal!: boolean

  createdAt!: Date
}
