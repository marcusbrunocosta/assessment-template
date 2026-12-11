import assert from 'node:assert/strict';
import { test } from 'node:test';
import { paymentSettings } from '../../src/payments/payment-simulator';

test('usa os padrões do desafio quando o ambiente não define o pagamento', () => {
  assert.deepEqual(paymentSettings({}), { min: 200, max: 1500, declineRate: 0.2 });
});

test('rejeita limites invertidos de latência e taxa de recusa inválida', () => {
  assert.throws(() => paymentSettings({ PAYMENT_MIN_LATENCY_MS: '20', PAYMENT_MAX_LATENCY_MS: '10' }), /Latências/);
  assert.throws(() => paymentSettings({ PAYMENT_DECLINE_RATE: '1.1' }), /PAYMENT_DECLINE_RATE/);
});
