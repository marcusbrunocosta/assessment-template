import type { ZodType } from 'zod';
import { ApiError } from './api-error';

export function validateBody<T>(schema: ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue?.path.join('.');
    const message = field ? `Campo inválido: ${field}` : (issue?.message ?? 'Corpo inválido');
    throw new ApiError(400, 'VALIDATION_ERROR', message);
  }
  return result.data;
}
