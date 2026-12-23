import type { PaymentMethod } from './api.ts';

export const PAYMENT_METHOD_NAMES: Record<PaymentMethod, string> = {
  cash: '現金',
  card: 'カード',
};
