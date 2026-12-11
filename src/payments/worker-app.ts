import 'reflect-metadata';
import { ConsoleLogger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { EventsModule } from '../events/events.module';
import { RabbitMqModule } from '../messaging/rabbitmq.module';
import { MongoModule } from '../mongo/mongo.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { PaymentOutboxPublisher } from './payment-outbox.publisher';
import { PaymentWorker } from './payment.worker';

@Module({
  imports: [MongoModule, EventsModule, RabbitMqModule, ReservationsModule],
  providers: [PaymentWorker, PaymentOutboxPublisher],
})
class WorkerModule {}

export function createWorker() {
  return NestFactory.createApplicationContext(WorkerModule, {
    abortOnError: false,
    logger: new ConsoleLogger({ json: true }),
  });
}
