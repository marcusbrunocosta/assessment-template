import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ApiError } from '../http/api-error';
import { createSeats, type EventDocument } from './events.domain';
import { EventsRepository, type EventChanges } from './events.repository';

interface CreateEvent {
  name: string;
  startsAt: Date;
  rows: number;
  seatsPerRow: number;
}

@Injectable()
export class EventsService {
  constructor(private readonly repository: EventsRepository) {}

  async create(input: CreateEvent) {
    const { name, startsAt, rows, seatsPerRow } = input;
    const event = { _id: randomUUID(), name, startsAt, version: 1 };
    const seats = createSeats(event._id, rows, seatsPerRow);
    await this.repository.create(event, seats);

    return {
      id: event._id,
      name,
      startsAt,
      version: event.version,
      seats: { total: seats.length, available: seats.length, held: 0, sold: 0 },
    };
  }

  async get(id: string) {
    const event = await this.findOrFail(id);
    return this.eventResponse(event);
  }

  async update(id: string, version: number, changes: EventChanges) {
    const event = await this.repository.update(id, version, changes);
    if (!event) {
      const current = await this.findOrFail(id);
      throw new ApiError(412, 'VERSION_MISMATCH', `Versão atual é ${current.version}`);
    }
    return this.eventResponse(event);
  }

  async listSeats(eventId: string) {
    await this.findOrFail(eventId);
    const seats = await this.repository.listSeats(eventId);
    return seats.map(({ seatId, status, reservationId }) => ({ id: seatId, status, reservationId }));
  }

  private async findOrFail(id: string) {
    const event = await this.repository.find(id);
    if (!event) {
      throw new ApiError(404, 'NOT_FOUND', 'Evento não encontrado');
    }
    return event;
  }

  private async eventResponse(event: EventDocument) {
    const counts = { AVAILABLE: 0, HELD: 0, SOLD: 0 };
    for (const { _id: status, count } of await this.repository.countSeatsByStatus(event._id)) {
      counts[status] = count;
    }

    return {
      id: event._id,
      name: event.name,
      startsAt: event.startsAt,
      version: event.version,
      seats: {
        total: counts.AVAILABLE + counts.HELD + counts.SOLD,
        available: counts.AVAILABLE,
        held: counts.HELD,
        sold: counts.SOLD,
      },
    };
  }
}
