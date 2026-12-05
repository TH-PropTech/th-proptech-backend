import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { NotificationsModule } from '../notifications/notifications.module'
import { Apartment } from '../properties/schemas/apartment.schema'
import { User } from '../users/schemas/user.schema'
import { ConversationsController } from './controllers/conversations.controller'
import { Conversation } from './schemas/conversation.schema'
import { ConversationsService } from './services/conversations.service'

@Module({
  imports: [
    TypeOrmModule.forFeature([Conversation, Apartment, User]),
    NotificationsModule,
  ],
  providers: [ConversationsService],
  controllers: [ConversationsController],
})
export class ChatModule {}
