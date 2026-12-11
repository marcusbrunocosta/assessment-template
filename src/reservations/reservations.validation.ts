import { z } from 'zod';
import { ApiError } from '../http/api-error';

export const reservationCreate = z.strictObject({
  seatIds: z.array(z.string().regex(/^[A-Z][1-9][0-9]*$/)).min(1).max(6)
    .refine((seats) => new Set(seats).size === seats.length, 'Não repita assentos no pedido'),
});

export function readIdempotencyKey(header: string | undefined): string {
  if (!header || header.length > 64) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Envie um Idempotency-Key de 1 a 64 caracteres');
  }
  return header;
}
