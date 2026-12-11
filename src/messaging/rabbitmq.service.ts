import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { connect } from 'amqp-connection-manager';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import { z } from 'zod';
import { tracePayment } from '../telemetry/messaging-telemetry';

const messageSchema = z.object({ reservationId: z.uuid() });

@Injectable()
export class RabbitMqService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitMqService.name);
  private readonly queue = process.env.PAYMENT_QUEUE ?? 'reservation-payments';
  private readonly connection = connect([
    process.env.RABBITMQ_URL ?? 'amqp://tickets:tickets-local@127.0.0.1:5672',
  ]);
  private readonly channel = this.connection.createChannel({
    confirm: true,
    json: true,
    publishTimeout: 5_000,
    setup: async (channel: ConfirmChannel) => {
      await channel.assertQueue(this.queue, { durable: true });
    },
  });

  async onModuleInit(): Promise<void> {
    this.channel.on('error', (error: unknown) => this.logger.error(error));
    try {
      await this.connection.connect({ timeout: 5_000 });
      await this.channel.waitForConnect();
    } catch (error) {
      await this.connection.close();
      throw error;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.channel.close();
    await this.connection.close();
  }

  isReady(): boolean {
    return this.connection.isConnected();
  }

  async publishReservationCreated(reservationId: string, headers: Record<string, string> = {}): Promise<void> {
    await this.channel.sendToQueue(this.queue, { reservationId }, {
      type: 'ReservationCreated',
      contentType: 'application/json',
      persistent: true,
      headers,
    });
  }

  async consumePayments(processPayment: (reservationId: string) => Promise<void>): Promise<void> {
    // O gerenciador roda este setup novamente ao reconectar.
    await this.channel.addSetup(async (channel: ConfirmChannel) => {
      await channel.prefetch(8);
      await channel.consume(this.queue, (message) => {
        if (message) void this.handleDelivery(channel, message, processPayment);
      }, { noAck: false });
    });
  }

  private async handleDelivery(
    channel: ConfirmChannel,
    message: ConsumeMessage,
    processPayment: (reservationId: string) => Promise<void>,
  ): Promise<void> {
    let retry = false;
    try {
      const reservationId = this.readReservationId(message);
      if (reservationId) {
        await tracePayment(this.queue, message.properties.headers, () => processPayment(reservationId));
      } else {
        this.logger.warn('Mensagem inválida descartada da fila de pagamentos');
      }
    } catch (error) {
      this.logger.error(error);
      retry = true;
    }

    try {
      // O ack precisa usar o mesmo canal que entregou a mensagem.
      if (retry) channel.nack(message, false, true);
      else channel.ack(message);
    } catch {
      this.logger.warn('Confirmação não enviada: o broker pode reentregar a mensagem');
    }
  }

  private readReservationId(message: ConsumeMessage): string | undefined {
    try {
      const data: unknown = JSON.parse(message.content.toString('utf8'));
      const result = messageSchema.safeParse(data);
      return result.success ? result.data.reservationId : undefined;
    } catch {
      return undefined;
    }
  }
}
