import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module';
import { MongoModule } from '../mongo/mongo.module';
import { ReservationsController } from './reservations.controller';
import { ReservationsRepository } from './reservations.repository';
import { ReservationsService } from './reservations.service';

@Module({
  imports: [EventsModule, MongoModule],
  controllers: [ReservationsController],
  providers: [ReservationsRepository, ReservationsService],
  exports: [ReservationsRepository],
})
export class ReservationsModule {}
