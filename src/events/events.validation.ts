import { z } from 'zod';
import { ApiError } from '../http/api-error';

const name = z.string().min(1).max(200);
const startsAt = z.string()
  .transform((value) => value.toUpperCase())
  .pipe(z.iso.datetime({ offset: true }))
  .refine((value) => /T\d{2}:\d{2}:\d{2}/.test(value), 'A data precisa incluir segundos')
  .transform((value) => new Date(value));

export const eventCreate = z.strictObject({
  name,
  startsAt,
  rows: z.number().int().min(1).max(26),
  seatsPerRow: z.number().int().min(1).max(100),
});

export const eventPatch = z.strictObject({ name, startsAt }).partial()
  .refine((body) => body.name !== undefined || body.startsAt !== undefined, {
    message: 'Envie name ou startsAt',
  });

export function readIfMatch(header: string | undefined): number {
  if (header === undefined) {
    throw new ApiError(428, 'PRECONDITION_REQUIRED', 'Envie o header If-Match');
  }

  const version = Number(header.slice(1, -1));
  if (!/^"[1-9]\d*"$/.test(header) || !Number.isSafeInteger(version)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'If-Match deve conter a versão entre aspas');
  }
  return version;
}
