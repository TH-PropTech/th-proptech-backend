import type { ObjectId } from 'typeorm'

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-CMT: gộp vào `CommunityEntry` (collection `community_entries`, `kind`).
 * Giữ lại để migration 009 đọc `community_posts` và làm kiểu phản hồi API.
 */
export class CommunityPost {
  _id!: ObjectId

  authorId!: string

  authorName!: string

  authorRole!: 'tenant' | 'landlord' | 'staff' | 'admin'

  title!: string

  content!: string

  projectName!: string

  topic!: 'qa' | 'review' | 'roommate'

  upvotes!: string[]

  commentsCount!: number

  images!: string[]

  status!: 'pending' | 'approved' | 'rejected'

  rejectReason?: string

  tags!: string[]

  createdAt!: Date

  updatedAt!: Date
}
