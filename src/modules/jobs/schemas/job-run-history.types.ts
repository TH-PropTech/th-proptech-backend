import type { ObjectId } from 'typeorm'

export type JobRunStatus = 'running' | 'success' | 'error'
export type JobRunTrigger = 'cron' | 'manual'

/** Lịch sử mỗi lần job nền chạy (bắt đầu / kết thúc / lỗi). */
/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-LOG: gộp vào `ActivityLog` (collection `activity_logs`, `kind: 'job-run'`).
 * Giữ lại để đọc collection cũ và migration 023. Không đăng ký forFeature, không ghi mới.
 */
export class JobRunHistory {
  _id!: ObjectId
  jobName!: string
  trigger!: JobRunTrigger
  status!: JobRunStatus
  startedAt!: Date
  finishedAt!: Date | null
  durationMs!: number | null
  result!: unknown
  error!: string | null
  createdAt!: Date
  updatedAt!: Date
}
