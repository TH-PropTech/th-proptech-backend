import type { ObjectId } from 'typeorm'

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-CMT: gộp vào `CommunityEntry` (collection `community_entries`, `kind`).
 * Giữ lại để migration 009 đọc `community_comments` và làm kiểu phản hồi API.
 */
export class CommunityComment {
  _id!: ObjectId

  postId!: string

  parentId!: string | null // NULL if it's a top-level comment, parentCommentId if nested

  authorId!: string

  authorName!: string

  authorRole!: 'tenant' | 'landlord' | 'staff'

  content!: string

  createdAt!: Date

  updatedAt!: Date
}
