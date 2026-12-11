import { setTimeout } from 'node:timers/promises';
import type { ReservationOutcome } from '../reservations/reservations.domain';

export function paymentSettings(env: NodeJS.ProcessEnv) {
  const min = Number(env.PAYMENT_MIN_LATENCY_MS ?? '200');
  const max = Number(env.PAYMENT_MAX_LATENCY_MS ?? '1500');
  const declineRate = Number(env.PAYMENT_DECLINE_RATE ?? '0.2');

  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < min || max > 2_147_483_647) {
    throw new Error('Latências de pagamento inválidas: informe inteiros não negativos, com min <= max');
  }
  if (!Number.isFinite(declineRate) || declineRate < 0 || declineRate > 1) {
    throw new Error('PAYMENT_DECLINE_RATE deve estar entre 0 e 1');
  }

  return { min, max, declineRate };
}

export async function simulatePayment({
  min, max, declineRate,
}: ReturnType<typeof paymentSettings>): Promise<ReservationOutcome> {
  const latency = min + Math.floor(Math.random() * (max - min + 1));
  await setTimeout(latency);
  return Math.random() < declineRate ? 'CANCELLED' : 'CONFIRMED';
}
