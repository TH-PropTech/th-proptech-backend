import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { NotificationsModule } from '../notifications/notifications.module'
import { CommunityEntry } from './schemas/community-entry.schema'
import { Dispute } from './schemas/dispute.schema'
import { CommunityService } from './services/community.service'
import { CommunityController } from './controllers/community.controller'

@Module({
  imports: [
    TypeOrmModule.forFeature([CommunityEntry, Dispute]),
    NotificationsModule,
  ],
  providers: [CommunityService],
  controllers: [CommunityController],
  exports: [TypeOrmModule, CommunityService],
})
export class CommunityModule {}
