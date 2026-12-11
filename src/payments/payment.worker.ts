import { Injectable, OnModuleInit } from '@nestjs/common';
import { EventsRepository } from '../events/events.repository';
import { RabbitMqService } from '../messaging/rabbitmq.service';
import { MongoService } from '../mongo/mongo.service';
import { ReservationsRepository } from '../reservations/reservations.repository';
import { writeLog } from '../telemetry/log';
import { confirmationDuration, reservations as reservationMetrics } from '../telemetry/metrics';
import { paymentSettings, simulatePayment } from './payment-simulator';

@Injectable()
export class PaymentWorker implements OnModuleInit {
  private readonly settings = paymentSettings(process.env);

  constructor(
    private readonly rabbit: RabbitMqService,
    private readonly mongo: MongoService,
    private readonly reservations: ReservationsRepository,
    private readonly events: EventsRepository,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.rabbit.consumePayments((reservationId) => this.process(reservationId));
  }

  private async process(reservationId: string): Promise<void> {
    const pending = await this.reservations.find(reservationId);
    if (pending?.status !== 'PENDING') return;

    // A espera simulada fica fora da transação para não segurar escritas no banco.
    const outcome = await simulatePayment(this.settings);
    const settled = await this.mongo.transaction(async (session) => {
      const reservation = await this.reservations.settlePending(reservationId, outcome, session);
      if (!reservation) return; // Outra entrega já finalizou esta reserva.

      const { eventId, seatIds } = reservation;
      const result = await this.events.settleSeats(eventId, seatIds, reservationId, outcome === 'CONFIRMED', session);
      if (result.modifiedCount !== seatIds.length) {
        throw new Error(`Assentos divergentes na reserva ${reservationId}`);
      }
      return reservation;
    });

    if (!settled) return;
    reservationMetrics.add(1, { outcome: outcome.toLowerCase() });
    if (outcome === 'CONFIRMED') {
      confirmationDuration.record(Math.max(0, settled.updatedAt.getTime() - settled.createdAt.getTime()) / 1_000);
    }
    writeLog('payment_settled', { reservation_id: reservationId, status: outcome });
  }
}
