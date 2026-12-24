import type { Maintenance } from './api.ts';
import { checkBookingDate, earliestStartTime } from './booking.ts';
import { addMinutes, isBefore, isReached, timesFrom } from './datetime.ts';
import { CLOSING_TIME, OPENING_TIME, SLOT_MINUTES } from './hours.ts';
import { ROOMS, type RoomId } from './rooms.ts';
import { checkText, trimText } from './text.ts';

/** 整備の決まり。画面とサーバーの両方で使う。 */

/** 選べる開始時刻と終了時刻。終了を開始より後にすれば、必ず30分から480分になる */
export const MAINTENANCE_START_TIMES = timesFrom(OPENING_TIME, CLOSING_TIME, SLOT_MINUTES);
export const MAINTENANCE_END_TIMES = MAINTENANCE_START_TIMES.map((time) =>
  addMinutes(time, SLOT_MINUTES),
);

export const MAINTENANCE_REASON_LENGTH = 40;

/** 整備として追加する内容。 */
export interface MaintenanceInput {
  room: RoomId;
  date: string;
  startTime: string;
  endTime: string;
  reason: string;
}

/** 入力の途中の内容。選んでいない項目は、空文字にする。 */
export type MaintenanceDraft = Record<keyof MaintenanceInput, string>;

/** 正しくない項目と、その理由。 */
export type MaintenanceErrors = Partial<MaintenanceDraft>;

type ParsedMaintenance =
  { input: MaintenanceInput; errors: null } | { input: null; errors: MaintenanceErrors };

/** 追加する内容を確かめる。すべて正しければ、理由の前後の空白を除いた内容を、input に入れて返す。 */
export function parseMaintenanceInput(draft: MaintenanceDraft, now: string): ParsedMaintenance {
  const { date, startTime, endTime } = draft;
  const reason = trimText(draft.reason);
  const room = ROOMS.find(({ id }) => id === draft.room);
  const errors: MaintenanceErrors = {};

  const dateError = checkDate(date, now);
  if (dateError) errors.date = dateError;
  if (!room) errors.room = '部屋を選んでください。';
  if (!MAINTENANCE_START_TIMES.includes(startTime)) {
    errors.startTime = describeChoices('開始時刻', startTime, MAINTENANCE_START_TIMES);
  } else if (!dateError && isBefore(date, startTime, now)) {
    const earliest = earliestStartTime(date, now, MAINTENANCE_START_TIMES);
    errors.startTime = `${startTime}は、もう過ぎています。${earliest}以降を選んでください。`;
  }
  if (!MAINTENANCE_END_TIMES.includes(endTime)) {
    errors.endTime = describeChoices('終了時刻', endTime, MAINTENANCE_END_TIMES);
  } else if (MAINTENANCE_START_TIMES.includes(startTime) && endTime <= startTime) {
    errors.endTime = '終了時刻は、開始時刻より後にしてください。';
  }

  const reasonError = checkText(reason, {
    name: '理由',
    limit: MAINTENANCE_REASON_LENGTH,
    isRequired: true,
  });
  if (reasonError) errors.reason = reasonError;

  if (!room || Object.keys(errors).length > 0) return { input: null, errors };
  return { input: { room: room.id, date, startTime, endTime, reason }, errors: null };
}

/** 日付が正しくない理由。範囲は予約と同じ。今日でも、始められる時刻が残っていなければ選べない。 */
function checkDate(date: string, now: string): string | null {
  const error = checkBookingDate(date, now);
  if (error || earliestStartTime(date, now, MAINTENANCE_START_TIMES)) return error;
  return '今日はもう、始められる時刻がありません。日付を変えてください。';
}

/** 選択肢にない時刻のときの理由。まだ選んでいなければ、短く書く。 */
function describeChoices(name: string, time: string, choices: string[]): string {
  if (!time) return `${name}を選んでください。`;
  const range = `${choices[0]}から${choices.at(-1)}まで`;
  return `${name}は、${range}の、${SLOT_MINUTES}分おきの時刻を指定してください。`;
}

/** 整備を解除できない理由。解除できれば null。 */
export function checkReleasable(
  { releasedAt, date, startTime }: Maintenance,
  now: string,
): string | null {
  if (releasedAt) return 'この整備は、もう解除されています。';
  return isReached(date, startTime, now) ? '開始時刻になったので、もう解除できません。' : null;
}
