import {
  addDays,
  addMinutes,
  DATE_FORMAT_ERROR,
  formatMonthDay,
  isBefore,
  isDate,
  timesFrom,
} from './datetime.ts';
import { CLOSING_TIME, OPENING_TIME, SLOT_MINUTES } from './hours.ts';
import { ROOMS, type RoomId } from './rooms.ts';
import { hasLineBreak, lengthOf, trimText } from './text.ts';

/** 予約の入力の決まり。画面とサーバーの両方で使う。 */

/** 選べる利用時間（分） */
export const DURATIONS = [60, 90, 120, 150, 180];

/** 選べる開始時刻。いちばん短い利用時間でも閉店までに終わるものだけ */
export const START_TIMES = timesFrom(OPENING_TIME, CLOSING_TIME, SLOT_MINUTES).filter(
  (time) => addMinutes(time, Math.min(...DURATIONS)) <= CLOSING_TIME,
);

/** 選べる人数。いちばん大きい部屋の定員まで */
export const PEOPLE = Array.from(
  { length: Math.max(...ROOMS.map(({ capacity }) => capacity)) },
  (_, index) => index + 1,
);

export const GROUP_NAME_LENGTH = 40;
export const MEMO_LENGTH = 200;

/** 今日から何日後まで予約できるか */
const LAST_DAY = 30;

/** 空室を探す条件。 */
export interface BookingConditions {
  date: string;
  startTime: string;
  durationMinutes: number;
  people: number;
}

/** 予約として登録する内容。料金と終了時刻は、サーバーが条件から決める。 */
export interface ReservationInput extends BookingConditions {
  room: RoomId;
  groupName: string;
  memo: string;
}

/** 入力の途中の内容。 */
export type ReservationDraft = Omit<ReservationInput, 'room'> & { room: string | null };

/** 正しくない項目と、その理由。 */
export type InputErrors = Partial<Record<keyof ReservationInput, string>>;

/** その日に最も早く始められる時刻。空室があるかは見ない。残っていなければ null。 */
export function earliestStartTime(date: string, now: string): string | null {
  if (date !== now.slice(0, 10)) return OPENING_TIME;
  return START_TIMES.find((time) => !isBefore(date, time, now)) ?? null;
}

/** 利用日が正しくない理由。正しければ null。 */
export function checkBookingDate(date: string, now: string): string | null {
  if (!isDate(date)) return DATE_FORMAT_ERROR;
  const today = now.slice(0, 10);
  const lastDate = addDays(today, LAST_DAY);
  if (date < today) {
    const range = `${formatMonthDay(today)}から${formatMonthDay(lastDate)}まで`;
    return `過去の日付は選べません。${range}の日付に変えてください。`;
  }
  if (date > lastDate) {
    return `選べるのは、${LAST_DAY}日後の${formatMonthDay(lastDate)}までです。利用日を変えてください。`;
  }
  return null;
}

/** 条件が正しくない理由を、項目ごとに返す。すべて正しければ null。 */
export function checkBookingConditions(
  { date, startTime, durationMinutes, people }: BookingConditions,
  now: string,
): InputErrors | null {
  const errors: InputErrors = {};

  const dateError = checkBookingDate(date, now);
  if (dateError) errors.date = dateError;

  const earliest = earliestStartTime(date, now);
  const isListed = START_TIMES.includes(startTime);
  if (earliest === null) {
    errors.startTime = '今日はもう、受け付けられる時刻がありません。利用日を変えてください。';
  } else if (!isListed) {
    const range = `${START_TIMES[0]}から${START_TIMES.at(-1)}まで`;
    errors.startTime = `開始時刻は、${range}の、${SLOT_MINUTES}分おきの時刻を指定してください。`;
  } else if (startTime < earliest) {
    errors.startTime = `${startTime}は、もう過ぎています。${earliest}以降を選んでください。`;
  }

  if (!DURATIONS.includes(durationMinutes)) {
    const range = `${DURATIONS[0]}分から${DURATIONS.at(-1)}分まで`;
    errors.durationMinutes = `利用時間は、${range}の、${SLOT_MINUTES}分単位で指定してください。`;
  } else if (earliest && isListed && addMinutes(startTime, durationMinutes) > CLOSING_TIME) {
    errors.durationMinutes = `${startTime}から${durationMinutes}分では、${CLOSING_TIME}までに収まりません。利用時間を短くするか、開始時刻か利用日を変えてください。`;
  }

  if (!PEOPLE.includes(people)) {
    errors.people = `人数は、${PEOPLE[0]}人から${PEOPLE.at(-1)}人までの整数で指定してください。`;
  }
  return Object.keys(errors).length > 0 ? errors : null;
}

type ParsedInput = { input: ReservationInput; errors: null } | { input: null; errors: InputErrors };

/**
 * 登録する内容を確かめる。
 *
 * すべて正しければ、団体名とメモの前後の空白を除いた内容を、input に入れて返す。
 */
export function parseReservationInput(draft: ReservationDraft, now: string): ParsedInput {
  const groupName = trimText(draft.groupName);
  const memo = trimText(draft.memo);
  const room = ROOMS.find(({ id }) => id === draft.room);

  const errors = checkBookingConditions(draft, now) ?? {};
  if (!room) {
    errors.room = '部屋を選んでください。';
  } else if (!errors.people && draft.people > room.capacity) {
    errors.people = `${room.id}室の定員は${room.capacity}人です。人数か部屋を変えてください。`;
  }
  if (!groupName) {
    errors.groupName = '団体名を入力してください。';
  } else if (hasLineBreak(groupName)) {
    errors.groupName = '団体名には、改行を入れられません。';
  } else if (lengthOf(groupName) > GROUP_NAME_LENGTH) {
    errors.groupName = describeLength('団体名', groupName, GROUP_NAME_LENGTH);
  }
  if (lengthOf(memo) > MEMO_LENGTH) {
    errors.memo = describeLength('メモ', memo, MEMO_LENGTH);
  }

  if (!room || Object.keys(errors).length > 0) return { input: null, errors };
  return { input: { ...draft, room: room.id, groupName, memo }, errors: null };
}

function describeLength(name: string, text: string, limit: number): string {
  return `${name}は${limit}文字までです。いまは${lengthOf(text)}文字あります。`;
}
