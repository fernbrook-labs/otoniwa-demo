import type { Reservation, ReservationContent } from './api.ts';
import type { ReservationInput } from './booking.ts';
import { addMinutes, isReached } from './datetime.ts';
import { priceOf } from './rooms.ts';

/** 予約の変更の決まり。画面とサーバーの両方で使う。 */

export const NO_CHANGES_ERROR = '変わった項目がありません。';

/** 予約を変更できない理由。変更できれば null。 */
export function checkChangeable(reservation: Reservation, now: string): string | null {
  const { status, date, startTime } = reservation;
  if (status !== 'reserved') return '変更できるのは、予約済の予約だけです。';
  if (isReached(date, startTime, now)) return '開始時刻になったので、もう変更できません。';
  return null;
}

/** 入力した内容。終了時刻と料金は、ここで決める。 */
export function toContent({ durationMinutes, ...input }: ReservationInput): ReservationContent {
  return {
    ...input,
    endTime: addMinutes(input.startTime, durationMinutes),
    price: priceOf(input.room, durationMinutes),
  };
}

/** 予約の、いまの内容。 */
export function contentOf(reservation: Reservation): ReservationContent {
  const { date, startTime, endTime, room, people, groupName, memo, price } = reservation;
  return { date, startTime, endTime, room, people, groupName, memo, price };
}

/** 変わった項目があるか。料金はほかの項目から決まるので、比べない。 */
export function hasChanges(before: ReservationContent, after: ReservationContent): boolean {
  const keys = ['date', 'startTime', 'endTime', 'room', 'people', 'groupName', 'memo'] as const;
  return keys.some((key) => before[key] !== after[key]);
}
