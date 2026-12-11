import 'reflect-metadata';
import { ConsoleLogger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { EventsModule } from './events/events.module';
import { HealthController } from './health/health.controller';
import { HttpErrorFilter } from './http/http-error.filter';
import { RabbitMqModule } from './messaging/rabbitmq.module';
import { MongoModule } from './mongo/mongo.module';
import { ReservationsModule } from './reservations/reservations.module';
import { httpTelemetry } from './telemetry/http-telemetry';

@Module({
  imports: [MongoModule, RabbitMqModule, EventsModule, ReservationsModule],
  controllers: [HealthController],
})
class AppModule {}

export async function createApp(): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    abortOnError: false,
    logger: new ConsoleLogger({ json: true }),
  });
  app.disable('etag'); // As rotas de eventos fornecem o ETag da versão explicitamente.
  app.use(httpTelemetry);
  app.useGlobalFilters(new HttpErrorFilter());
  return app;
}
