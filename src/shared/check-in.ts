import type { Reservation } from './api.ts';
import { isReached } from './datetime.ts';

/** 入室の決まり。画面とサーバーの両方で使う。 */

/**
 * 予約を入室にできない理由。入室にできれば null。
 *
 * unsettled は、同じ部屋で利用中のまま、精算が済んでいない予約。
 */
export function checkCheckInable(
  reservation: Reservation,
  now: string,
  unsettled: Reservation | null,
): string | null {
  const { status, date, startTime, endTime } = reservation;
  if (status !== 'reserved') return '入室にできるのは、予約済の予約だけです。';
  if (!isReached(date, startTime, now)) return '開始時刻になるまで、入室にできません。';
  if (isReached(date, endTime, now)) return '終了時刻になったので、もう入室にできません。';
  if (unsettled) {
    return `同じ部屋の${unsettled.number}（${unsettled.groupName}）の精算が、先に必要です。`;
  }
  return null;
}
