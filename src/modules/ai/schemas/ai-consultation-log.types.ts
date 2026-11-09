import type { ObjectId } from 'typeorm'

export interface MessageItem {
  role: 'user' | 'assistant' | 'system'
  content: string
  timestamp: Date
}

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-LOG: gộp vào `ActivityLog` (collection `activity_logs`, `kind: 'ai-consultation'`).
 * Giữ lại để đọc collection cũ và migration 023. Không đăng ký forFeature, không ghi mới.
 */
export class AiConsultationLog {
  _id!: ObjectId

  logId!: string

  userId?: string | null

  messages!: MessageItem[]

  status!:
    | 'pending'
    | 'email_sent'
    | 'in_progress'
    | 'completed'
    | 'transferred'
    | 'failed'

  result!: 'interested' | 'not_interested' | 'registered' | 'completed'

  recommendedPackage?: string | null

  duration!: number

  notes?: string | null

  systemPrompt?: string | null

  createdAt!: Date

  updatedAt!: Date
}
