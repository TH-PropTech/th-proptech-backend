import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets'
import { WebSocket } from 'ws'
import type { UserPayload } from '../../auth/interfaces/auth.interface'
import type {
  NotificationCreatedEvent,
  NotificationsPublisher,
  RealtimePublisher,
} from './notifications.publisher'

const AUTH_TIMEOUT_MS = 5_000
const HEARTBEAT_INTERVAL_MS = 30_000
const UNAUTHORIZED_CLOSE_CODE = 4401

type ClientSession = {
  authTimeout: ReturnType<typeof setTimeout>
  userId?: string
  isAlive: boolean
}

type AuthMessage = { token?: unknown }

@Injectable()
@WebSocketGateway({ path: '/ws/notifications' })
export class NotificationsGateway
  implements
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnGatewayInit,
    OnApplicationShutdown,
    NotificationsPublisher,
    RealtimePublisher
{
  private readonly logger = new Logger(NotificationsGateway.name)
  private readonly clients = new Map<WebSocket, ClientSession>()
  /** Chỉ mục userId -> kết nối đã xác thực, để fan-out không duyệt mọi client. */
  private readonly byUser = new Map<string, Set<WebSocket>>()
  private heartbeat: ReturnType<typeof setInterval> | undefined

  constructor(private readonly jwtService: JwtService) {}

  afterInit(): void {
    this.heartbeat = setInterval(
      () => this.runHeartbeat(),
      HEARTBEAT_INTERVAL_MS
    )
  }

  handleConnection(client: WebSocket): void {
    const authTimeout = setTimeout(() => {
      if (!this.clients.get(client)?.userId) this.closeUnauthorized(client)
    }, AUTH_TIMEOUT_MS)

    this.clients.set(client, { authTimeout, isAlive: true })
    client.on('pong', () => {
      const session = this.clients.get(client)
      if (session) session.isAlive = true
    })
  }

  handleDisconnect(client: WebSocket): void {
    const session = this.clients.get(client)
    if (session) {
      clearTimeout(session.authTimeout)
      if (session.userId) this.unindex(session.userId, client)
    }
    this.clients.delete(client)
  }

  @SubscribeMessage('auth')
  handleAuth(
    @ConnectedSocket() client: WebSocket,
    @MessageBody() data: AuthMessage
  ): void {
    const session = this.clients.get(client)
    if (!session || typeof data?.token !== 'string') {
      this.closeUnauthorized(client)
      return
    }

    try {
      const payload = this.jwtService.verify<UserPayload>(data.token)
      if (!payload._id) {
        this.closeUnauthorized(client)
        return
      }
      clearTimeout(session.authTimeout)
      if (session.userId) this.unindex(session.userId, client)
      session.userId = payload._id
      this.index(payload._id, client)
    } catch {
      // Không ghi token hay nội dung lỗi vì có thể chứa phần của token.
      this.logger.warn('Rejected invalid notification realtime authentication')
      this.closeUnauthorized(client)
    }
  }

  publish(event: NotificationCreatedEvent): Promise<void> {
    this.pushToUsers([event.userId], 'notification.created', {
      notification: event.notification,
      unreadCount: event.unreadCount,
    })
    return Promise.resolve()
  }

  pushToUsers(userIds: readonly string[], event: string, data: unknown): void {
    const message = JSON.stringify({ event, data })
    for (const userId of new Set(userIds)) {
      for (const client of this.byUser.get(userId) ?? []) {
        this.send(client, message)
      }
    }
  }

  isOnline(userId: string): boolean {
    return (this.byUser.get(userId)?.size ?? 0) > 0
  }

  onApplicationShutdown(): void {
    if (this.heartbeat) clearInterval(this.heartbeat)
    this.heartbeat = undefined
    for (const [client, session] of this.clients) {
      clearTimeout(session.authTimeout)
      client.terminate()
    }
    this.clients.clear()
    this.byUser.clear()
  }

  private runHeartbeat(): void {
    for (const [client, session] of this.clients) {
      if (!session.isAlive) {
        client.terminate()
        this.handleDisconnect(client)
        continue
      }
      session.isAlive = false
      client.ping()
    }
  }

  private index(userId: string, client: WebSocket): void {
    const sockets = this.byUser.get(userId) ?? new Set<WebSocket>()
    sockets.add(client)
    this.byUser.set(userId, sockets)
  }

  private unindex(userId: string, client: WebSocket): void {
    const sockets = this.byUser.get(userId)
    if (!sockets) return
    sockets.delete(client)
    if (sockets.size === 0) this.byUser.delete(userId)
  }

  private closeUnauthorized(client: WebSocket): void {
    client.close(UNAUTHORIZED_CLOSE_CODE, 'Unauthorized')
    this.handleDisconnect(client)
  }

  private send(client: WebSocket, message: string): void {
    if (client.readyState !== WebSocket.OPEN) return
    try {
      client.send(message)
    } catch (error) {
      this.logger.warn(
        `Failed to deliver notification to a socket: ${
          error instanceof Error ? error.message : 'unknown error'
        }`
      )
    }
  }
}
