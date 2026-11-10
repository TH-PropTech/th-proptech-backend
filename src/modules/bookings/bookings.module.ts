import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { Booking } from './schemas/booking.schema'
import { Apartment } from '../properties/schemas/apartment.schema'
import { User } from '../users/schemas/user.schema'
import { BookingsService } from './services/bookings.service'
import { BookingsController } from './controllers/bookings.controller'
import { NotificationsModule } from '../notifications/notifications.module'
import { PropertiesModule } from '../properties/properties.module'

@Module({
  imports: [
    TypeOrmModule.forFeature([Booking, Apartment, User]),
    NotificationsModule,
    PropertiesModule,
  ],
  providers: [BookingsService],
  controllers: [BookingsController],
  exports: [TypeOrmModule, BookingsService],
})
export class BookingsModule {}
