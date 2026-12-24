import type { PaymentMethod, SalesResponse, Settlement } from '../shared/api.ts';
import { PAYMENT_METHOD_NAMES } from '../shared/payment.ts';
import type { Database } from './database.ts';
import { listSettlements } from './reservations.ts';

/** 1日の売上。 */
export function readSales(db: Database, date: string): SalesResponse {
  const settlements = listSettlements(db, date);
  const totalOf = (method: PaymentMethod) =>
    settlements
      .filter(({ paymentMethod }) => paymentMethod === method)
      .reduce((total, { amount }) => total + amount, 0);
  const [cashTotal, cardTotal] = [totalOf('cash'), totalOf('card')];
  return {
    settlementCount: settlements.length,
    cashTotal,
    cardTotal,
    total: cashTotal + cardTotal,
    settlements,
  };
}

const CSV_HEADER = '予約番号,精算日時,室,支払方法,金額';

/**
 * 売上の明細をCSVにする。Excel が文字コードを見分けられるように、先頭にBOMを付ける。
 *
 * どの値にもカンマ、引用符、改行が入らないので、引用符では囲まない。
 */
export function toCsv(settlements: Settlement[]): string {
  const rows = settlements.map(({ number, settledAt, room, paymentMethod, amount }) =>
    [
      number,
      settledAt.slice(0, 19).replace('T', ' '),
      room,
      PAYMENT_METHOD_NAMES[paymentMethod],
      amount,
    ].join(','),
  );
  return `\uFEFF${[CSV_HEADER, ...rows].map((row) => `${row}\r\n`).join('')}`;
}
