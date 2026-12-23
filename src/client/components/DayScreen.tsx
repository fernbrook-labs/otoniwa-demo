import type { ReactNode } from 'react';
import { useApi } from '../api.ts';
import type { ServerClock } from '../clock.ts';
import { useSelectedDate } from '../date.ts';
import { DateBar } from './DateBar.tsx';
import { LoadNotice } from './LoadNotice.tsx';

interface DayScreenProps<T> {
  /** 画面の見出し。画面の名前はナビで分かるので、読み上げだけで伝える */
  title: string;
  /** その日の内容を読む、APIの経路 */
  path: string;
  clock: ServerClock;
  /** 日付の行の右端に置くボタン。日付が決まるまでは null を渡す */
  action?: (date: string | null) => ReactNode;
  className?: string | undefined;
  children: (data: T) => ReactNode;
}

/** 日付を選んで、その日の内容を見る画面。 */
export function DayScreen<T>(props: DayScreenProps<T>) {
  const { title, path, clock, action, className, children } = props;
  const { date, today, select } = useSelectedDate(clock);
  const result = useApi<T>(date && `${path}?date=${date}`);
  const { data } = result;

  return (
    <>
      <h1 className="visually-hidden">{title}</h1>
      <DateBar date={date} today={today} onSelect={select}>
        {action?.(date)}
      </DateBar>
      <div className={className}>
        {(!data || result.failed) && (
          <LoadNotice
            failed={date ? result.failed : clock.failed}
            loading={date ? result.loading : clock.loading}
            stale={data !== undefined}
            onRetry={date ? result.reload : clock.synchronize}
          />
        )}
        {data && children(data)}
      </div>
    </>
  );
}
