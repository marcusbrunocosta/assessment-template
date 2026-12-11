import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { MongoServerError, type ClientSession } from 'mongodb';
import { EventsRepository } from '../events/events.repository';
import { ApiError } from '../http/api-error';
import { MongoService } from '../mongo/mongo.service';
import { messageTraceHeaders } from '../telemetry/messaging-telemetry';
import { reservations as reservationMetrics } from '../telemetry/metrics';
import { isSameRequest, type ReservationDocument, type ReservationRequest } from './reservations.domain';
import { ReservationsRepository } from './reservations.repository';

@Injectable()
export class ReservationsService {
  constructor(
    private readonly mongo: MongoService,
    private readonly events: EventsRepository,
    private readonly reservations: ReservationsRepository,
  ) {}

  async create(request: ReservationRequest, idempotencyKey: string) {
    const { reservation, created } = await this.saveOrReplay(request, idempotencyKey);
    if (created) reservationMetrics.add(1, { outcome: 'created' });
    return this.response(reservation);
  }

  private async saveOrReplay(request: ReservationRequest, idempotencyKey: string) {
    try {
      return await this.mongo.transaction(async (session) => {
        const existing = await this.reservations.findByKey(idempotencyKey, session);
        if (existing) return { reservation: this.replay(existing, request), created: false };

        const reservation = await this.createPending(request, idempotencyKey, session);
        return { reservation, created: true };
      });
    } catch (error) {
      if (!(error instanceof MongoServerError) || error.code !== 11000) throw error;

      // Outra transação gravou a chave primeiro. A nossa já foi desfeita.
      const existing = await this.reservations.findByKey(idempotencyKey);
      if (!existing) throw error;
      return { reservation: this.replay(existing, request), created: false };
    }
  }

  async get(id: string) {
    const reservation = await this.reservations.find(id);
    if (!reservation) throw new ApiError(404, 'NOT_FOUND', 'Reserva não encontrada');
    return this.response(reservation);
  }

  private async createPending(request: ReservationRequest, idempotencyKey: string, session: ClientSession) {
    const { eventId, seatIds } = request;
    if (!await this.events.find(eventId, session)) {
      throw new ApiError(404, 'NOT_FOUND', 'Evento não encontrado');
    }

    const seats = await this.events.findSeats(eventId, seatIds, session);
    const missing = seatIds.find((id) => !seats.some((seat) => seat.seatId === id));
    if (missing) throw new ApiError(400, 'VALIDATION_ERROR', `Assento ${missing} não existe no evento`);

    const unavailable = seats.find((seat) => seat.status !== 'AVAILABLE');
    if (unavailable) throw new ApiError(409, 'SEAT_UNAVAILABLE', `Assento ${unavailable.seatId} indisponível`);

    const now = new Date();
    const reservation: ReservationDocument = {
      _id: randomUUID(), eventId, seatIds, idempotencyKey, status: 'PENDING', createdAt: now, updatedAt: now,
      // A intenção de publicar é gravada junto com a reserva e os assentos.
      paymentPublishAfter: now, paymentTraceHeaders: messageTraceHeaders(),
    };
    const held = await this.events.holdSeats(eventId, seatIds, reservation._id, session);
    if (held.modifiedCount !== seatIds.length) {
      throw new ApiError(409, 'SEAT_UNAVAILABLE', 'Nem todos os assentos estão disponíveis');
    }
    await this.reservations.create(reservation, session);
    return reservation;
  }

  private replay(existing: ReservationDocument, request: ReservationRequest) {
    if (!isSameRequest(existing, request)) {
      throw new ApiError(422, 'IDEMPOTENCY_KEY_REUSED', 'A chave já foi usada com outro pedido');
    }
    return existing;
  }

  private response(reservation: ReservationDocument) {
    const { _id, eventId, seatIds, status, createdAt, updatedAt } = reservation;
    return { id: _id, eventId, seatIds, status, createdAt, updatedAt };
  }
}
