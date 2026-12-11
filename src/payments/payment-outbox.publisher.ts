import { setTimeout } from 'node:timers/promises';
import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { RabbitMqService } from '../messaging/rabbitmq.service';
import { ReservationsRepository } from '../reservations/reservations.repository';

const pollIntervalMs = 250;
// A tentativa fica reservada por mais tempo que o timeout de publicação (5 s).
const retryDelayMs = 10_000;

@Injectable()
export class PaymentOutboxPublisher implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(PaymentOutboxPublisher.name);
  private stopping = false;
  private publishing?: Promise<void>;

  constructor(
    private readonly reservations: ReservationsRepository,
    private readonly rabbit: RabbitMqService,
  ) {}

  onApplicationBootstrap(): void {
    this.publishing = this.run();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    await this.publishing;
  }

  private async run(): Promise<void> {
    while (!this.stopping) {
      try {
        const now = new Date();
        const reservation = await this.reservations.claimPaymentPublication(now, new Date(now.getTime() + retryDelayMs));
        if (reservation) {
          await this.rabbit.publishReservationCreated(reservation._id, reservation.paymentTraceHeaders);
          await this.reservations.markPaymentPublished(reservation._id);
          continue;
        }
      } catch (error) {
        this.logger.error('Falha na publicação da outbox; será tentada novamente', error);
      }
      await setTimeout(pollIntervalMs);
    }
  }
}
