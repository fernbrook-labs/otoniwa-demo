import { isDate } from '../shared/datetime.ts';
import type { ScreenPath } from '../shared/screens.ts';
import type { ServerClock } from './clock.ts';
import { navigate, useSearch } from './router.tsx';

interface SelectedDate {
  /** 表示する日付。決まるまでは null */
  date: string | null;
  /** サーバーの今日。時計を取得できるまでは null */
  today: string | null;
  /** 表示する日付を変える。null なら「今日」に戻す */
  select: (date: string | null) => void;
}

/**
 * 画面に表示する日付。URLの date に持ち、なければサーバーの今日にする。
 *
 * 今日を選んだときは date を外す。開いたまま日付が変わっても、新しい今日を表示するため。
 */
export function useSelectedDate(clock: ServerClock): SelectedDate {
  const selected = new URLSearchParams(useSearch()).get('date');
  const today = clock.now?.slice(0, 10) ?? null;
  return {
    date: selected && isDate(selected) ? selected : today,
    today,
    select(date) {
      // 西暦9999年の次の日など、扱えない日付には動かない
      if (date !== null && !isDate(date)) return;
      navigate(pathWithDate(window.location.pathname, date, today), { replace: true });
    },
  };
}

/** その日の、予約台帳か整備枠の画面に移る。画面の日付を変えるだけなら、履歴を増やさない。 */
export function showDay(pathname: ScreenPath, date: string, today: string): void {
  const replace = window.location.pathname === pathname;
  navigate(pathWithDate(pathname, date, today), { replace });
}

/** その日付を表示するURL。 */
export function pathWithDate(pathname: string, date: string | null, today: string | null): string {
  return date === null || date === today ? pathname : `${pathname}?date=${date}`;
}
