import type { ReactNode } from 'react';
import { addDays, formatMonthDay, formatYear } from '../../shared/datetime.ts';
import { useIsWide } from '../media.ts';
import { Calendar, useCalendar } from './Calendar.tsx';
import styles from './DateBar.module.css';

interface DateBarProps {
  /** 表示している日付。決まるまでは null */
  date: string | null;
  today: string | null;
  /** 日付を選んだとき。null なら「今日」 */
  onSelect: (date: string | null) => void;
  /** 右端に置くボタン */
  children?: ReactNode;
}

/** 表示する日付を選ぶ行。前日、翌日、日付の選択、「今日」を置く。 */
export function DateBar({ date, today, onSelect, children }: DateBarProps) {
  const isWide = useIsWide();
  const calendar = useCalendar();

  return (
    <div className={styles.bar}>
      {date && (
        <>
          <button
            type="button"
            className={`${styles.button} ${styles.previous}`}
            aria-label="前日"
            onClick={() => onSelect(addDays(date, -1))}
          >
            ‹
          </button>
          <h2 className={styles.date}>
            <button type="button" aria-haspopup="dialog" onClick={calendar.open}>
              <span>{formatYear(date)}</span>
              <span>{formatMonthDay(date)}</span>
            </button>
          </h2>
          <button
            type="button"
            className={`${styles.button} ${styles.next}`}
            aria-label="翌日"
            onClick={() => onSelect(addDays(date, 1))}
          >
            ›
          </button>
          {isWide && (
            <button
              type="button"
              className={`${styles.button} ${styles.today}`}
              onClick={() => onSelect(null)}
            >
              今日
            </button>
          )}
          {calendar.isOpen && (
            <Calendar
              date={date}
              openAt={date}
              today={today}
              hasToday={!isWide}
              onSelect={onSelect}
              onClose={calendar.close}
            />
          )}
        </>
      )}
      <div className={styles.actions}>{children}</div>
    </div>
  );
}
