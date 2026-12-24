import { toDateTime } from '../shared/datetime.ts';

/** サーバーの時計。日時に関わる判定と記録には、必ずこれを使う。 */
export interface Clock {
  now(): string;
  readonly fixed: boolean;
}

export const systemClock: Clock = {
  now: () => toDateTime(Date.now()),
  fixed: false,
};

export function fixedClock(dateTime: string): Clock {
  return { now: () => dateTime, fixed: true };
}
