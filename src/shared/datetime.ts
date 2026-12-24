/**
 * 日付と時刻の計算。店の時刻はすべて日本時間で、実行環境のタイムゾーンは使わない。
 *
 * 日付は「2027-01-16」、時刻は「12:15」、日時は「2027-01-16T12:15:00+09:00」の文字列で扱う。
 * 桁がそろっているので、文字列のまま前後を比べられる。
 */

const JAPAN_OFFSET = 9 * 60 * 60 * 1000;
export const WEEKDAYS = [...'日月火水木金土'];

/** 日付の形が正しくないときの理由 */
export const DATE_FORMAT_ERROR = '実在する日付を 2027-01-16 の形で指定してください。';

/** ミリ秒で表した時刻を、日時にする。秒未満は切り捨てる。 */
export function toDateTime(time: number): string {
  return `${new Date(time + JAPAN_OFFSET).toISOString().slice(0, 19)}+09:00`;
}

/** 「2027-01-16T12:15:00」の形で、実在する日時か。 */
export function isLocalDateTime(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(text)) return false;
  const time = Date.parse(`${text}Z`);
  // 2月30日や24時は、別の日時に読み替えられるので、書き戻して比べる
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text);
}

/** 「2027-01-16」の形で、実在する日付か。 */
export function isDate(text: string): boolean {
  return isLocalDateTime(`${text}T00:00:00`);
}

/** 日付を、決まった日数だけ動かす。 */
export function addDays(date: string, days: number): string {
  const day = toUtc(date);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** 日付のある月を、日曜から始まる週ごとに並べる。前後の月に当たるマスは null にする。 */
export function weeksOf(date: string): (string | null)[][] {
  const month = date.slice(0, 7);
  const firstDay = `${month}-01`;
  const weeks: (string | null)[][] = [];
  for (let sunday = -toUtc(firstDay).getUTCDay(); sunday < 31; sunday += 7) {
    const days = Array.from({ length: 7 }, (_, index) => addDays(firstDay, sunday + index));
    const week = days.map((day) => (day.startsWith(month) ? day : null));
    if (week.some((day) => day !== null)) weeks.push(week);
  }
  return weeks;
}

function toUtc(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

/** 同じ日の2つの時刻の間の分数。 */
export function minutesBetween(startTime: string, endTime: string): number {
  return toMinutes(endTime) - toMinutes(startTime);
}

/** ある日の、開始から終了まで。 */
export interface TimeRange {
  date: string;
  startTime: string;
  endTime: string;
}

type Times = Pick<TimeRange, 'startTime' | 'endTime'>;

/** 同じ日の2つの枠が重なるか。前の終わりと次の始まりが同じ時刻なら、重ならない。 */
export function overlaps(a: Times, b: Times): boolean {
  return a.startTime < b.endTime && b.startTime < a.endTime;
}

/** 開始から、終了の前までの時刻を、決まった分数おきに並べる。 */
export function timesFrom(startTime: string, endTime: string, minutes: number): string[] {
  const times: string[] = [];
  for (let time = startTime; time < endTime; time = addMinutes(time, minutes)) times.push(time);
  return times;
}

/** 時刻を、決まった分数だけ動かす。同じ日の中で使う。 */
export function addMinutes(time: string, minutes: number): string {
  const total = toMinutes(time) + minutes;
  const [hour, minute] = [Math.floor(total / 60), total % 60];
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function toMinutes(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

/** その日のその時刻が、日時より前か。ちょうど同じなら、前ではない。 */
export function isBefore(date: string, time: string, dateTime: string): boolean {
  return `${date}T${time}:00+09:00` < dateTime;
}

/** その日のその時刻になったか。ちょうど同じなら、なっている。 */
export function isReached(date: string, time: string, now: string): boolean {
  return `${date}T${time}:00+09:00` <= now;
}

/** 「2027年1月16日（土）」 */
export function formatDate(date: string): string {
  return formatYear(date) + formatMonthDay(date);
}

/** 「2027年1月」 */
export function formatMonth(date: string): string {
  return `${formatYear(date)}${Number(date.slice(5, 7))}月`;
}

/** 「2027年」 */
export function formatYear(date: string): string {
  return `${Number(date.slice(0, 4))}年`;
}

/** 「1月16日（土）」 */
export function formatMonthDay(date: string): string {
  const weekday = WEEKDAYS[toUtc(date).getUTCDay()];
  return `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日（${weekday}）`;
}

/** 「1月16日（土）13:00 – 15:00」 */
export function formatTimeRange({ date, startTime, endTime }: TimeRange): string {
  return `${formatMonthDay(date)}${startTime} – ${endTime}`;
}

/** 日時を「2027年1月16日（土）12:15」にする。 */
export function formatDateTime(dateTime: string): string {
  return formatDate(dateTime.slice(0, 10)) + dateTime.slice(11, 16);
}

/** 日時を「1月16日（土）12:15」にする。 */
export function formatClock(dateTime: string): string {
  return `${formatMonthDay(dateTime.slice(0, 10))}${dateTime.slice(11, 16)}`;
}
