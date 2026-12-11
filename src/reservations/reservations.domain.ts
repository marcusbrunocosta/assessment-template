export type ReservationOutcome = 'CONFIRMED' | 'CANCELLED';
export type ReservationStatus = 'PENDING' | ReservationOutcome;

export interface ReservationRequest {
  eventId: string;
  seatIds: string[];
}

export interface ReservationDocument extends ReservationRequest {
  _id: string;
  idempotencyKey: string;
  status: ReservationStatus;
  createdAt: Date;
  updatedAt: Date;
  paymentPublishAfter?: Date;
  paymentPublishedAt?: Date;
  paymentTraceHeaders?: Record<string, string>;
}

export function isSameRequest(saved: ReservationRequest, incoming: ReservationRequest): boolean {
  return saved.eventId === incoming.eventId
    && saved.seatIds.length === incoming.seatIds.length
    && saved.seatIds.every((seatId, index) => seatId === incoming.seatIds[index]);
}
