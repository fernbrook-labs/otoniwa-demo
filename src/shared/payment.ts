import type { PaymentMethod, Reservation } from './api.ts';
import { formatPrice } from './rooms.ts';

/** 精算の決まり。画面とサーバーの両方で使う。 */

export const PAYMENT_METHOD_NAMES: Record<PaymentMethod, string> = {
  cash: '現金',
  card: 'カード',
};

export const PAYMENT_METHOD_ERROR = '支払方法を選んでください。';

/** 予約を精算できない理由。精算できれば null。終了時刻を過ぎていてもよい。 */
export function checkSettleable({ status }: Reservation): string | null {
  return status === 'in_use' ? null : '精算できるのは、利用中の予約だけです。';
}

/** 精算した予約の「現金 3,000円」。 */
export function describePayment({ paymentMethod, price }: Reservation): string {
  return `${paymentMethod ? PAYMENT_METHOD_NAMES[paymentMethod] : ''} ${formatPrice(price)}`;
}
