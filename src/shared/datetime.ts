/**
 * 日付と時刻の計算。店の時刻はすべて日本時間で、実行環境のタイムゾーンは使わない。
 *
 * 日付は「2027-01-16」、時刻は「12:15」、日時は「2027-01-16T12:15:00+09:00」の文字列で扱う。
 * 桁がそろっているので、文字列のまま前後を比べられる。
 */

const JAPAN_OFFSET = 9 * 60 * 60 * 1000;
const WEEKDAYS = '日月火水木金土';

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

/** 同じ日の2つの時刻の間の分数。 */
export function minutesBetween(startTime: string, endTime: string): number {
  return toMinutes(endTime) - toMinutes(startTime);
}

/** 開始から、終了の前までの時刻を、決まった分数おきに並べる。 */
export function timesFrom(startTime: string, endTime: string, minutes: number): string[] {
  const times: string[] = [];
  for (let time = toMinutes(startTime); time < toMinutes(endTime); time += minutes) {
    const [hour, minute] = [Math.floor(time / 60), time % 60];
    times.push(`${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
  }
  return times;
}

function toMinutes(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

/** 「2027年1月16日（土）」 */
export function formatDate(date: string): string {
  return `${Number(date.slice(0, 4))}年${formatMonthDay(date)}`;
}

/** 「1月16日（土）」 */
export function formatMonthDay(date: string): string {
  const weekday = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
  return `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日（${weekday}）`;
}

/** 日時を「1月16日（土）12:15」にする。 */
export function formatClock(dateTime: string): string {
  return `${formatMonthDay(dateTime.slice(0, 10))}${dateTime.slice(11, 16)}`;
}
