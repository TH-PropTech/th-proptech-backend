export const NOTIFICATIONS_PUBLISHER = Symbol('NOTIFICATIONS_PUBLISHER')

/** Hình dạng thông báo gửi qua WebSocket; cùng khóa với JSON của REST. */
export type NotificationPayload = Readonly<{
  _id: string
  title: string
  body: string
  type: string
  isRead: boolean
  data: Record<string, unknown>
  createdAt: string
}>

export type NotificationCreatedEvent = Readonly<{
  userId: string
  notification: NotificationPayload
  unreadCount: number
}>

export interface NotificationsPublisher {
  publish(event: NotificationCreatedEvent): Promise<void>
}

export const REALTIME_PUBLISHER = Symbol('REALTIME_PUBLISHER')

/**
 * Đẩy sự kiện theo tên (`chat:message`, ...) tới mọi kết nối đang mở của các
 * user nhận trên kênh `/ws/notifications`. Không ném lỗi: realtime là kênh phụ.
 */
export interface RealtimePublisher {
  pushToUsers(userIds: readonly string[], event: string, data: unknown): void
  isOnline(userId: string): boolean
}
