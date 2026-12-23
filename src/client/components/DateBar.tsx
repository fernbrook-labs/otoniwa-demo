import { type MouseEvent, type ReactNode, useState } from 'react';
import { addDays, formatMonthDay, formatYear } from '../../shared/datetime.ts';
import { useIsWide } from '../media.ts';
import { Calendar } from './Calendar.tsx';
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
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);

  const openCalendar = (event: MouseEvent<HTMLElement>) => {
    // Safari は、押したボタンにフォーカスを移さない。閉じたときに、ここへ戻るようにする
    event.currentTarget.focus();
    setIsCalendarOpen(true);
  };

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
            <button type="button" aria-haspopup="dialog" onClick={openCalendar}>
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
          {isCalendarOpen && (
            <Calendar
              date={date}
              today={today}
              hasToday={!isWide}
              onSelect={onSelect}
              onClose={() => setIsCalendarOpen(false)}
            />
          )}
        </>
      )}
      <div className={styles.actions}>{children}</div>
    </div>
  );
}
