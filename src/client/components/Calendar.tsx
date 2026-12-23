import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  addDays,
  formatDate,
  formatMonth,
  isDate,
  WEEKDAYS,
  weeksOf,
} from '../../shared/datetime.ts';
import buttonStyles from '../styles/button.module.css';
import styles from './Calendar.module.css';

interface CalendarProps {
  /** 表示している日付 */
  date: string;
  today: string | null;
  /** 「今日」のボタンを置くか */
  hasToday: boolean;
  /** 日付を選んだとき。null なら「今日」 */
  onSelect: (date: string | null) => void;
  onClose: () => void;
}

const DAYS_BY_KEY = new Map([
  ['ArrowLeft', -1],
  ['ArrowRight', 1],
  ['ArrowUp', -7],
  ['ArrowDown', 7],
]);

/** 日付を選ぶ、1か月分のカレンダー。親要素のすぐ下に開く。 */
export function Calendar({ date, today, hasToday, onSelect, onClose }: CalendarProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  /** いま指している日。表示する月も、Tabキーで止まる日も、この日で決まる */
  const [cursor, setCursor] = useState(date);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog?.parentElement || dialog.open) return;
    const { left, bottom } = dialog.parentElement.getBoundingClientRect();
    dialog.style.left = `${left + window.scrollX}px`;
    dialog.style.top = `${bottom + window.scrollY + 8}px`;
    dialog.showModal();
    focusCursor(dialog);
  }, []);

  // 先に <dialog> を閉じて、日付のボタンにフォーカスを戻す。そのあとなら、部品を外してもよい
  const close = () => {
    dialogRef.current?.close();
    onClose();
  };

  const select = (selected: string | null) => {
    close();
    onSelect(selected);
  };

  const move = (to: string) => {
    if (isDate(to)) setCursor(to);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    // Alt+← で前の画面に戻る操作などは、ブラウザに任せる
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const days = DAYS_BY_KEY.get(event.key);
    if (!days || !dialogRef.current) return;
    event.preventDefault();
    flushSync(() => move(addDays(cursor, days)));
    focusCursor(dialogRef.current);
  };

  const weeks = weeksOf(cursor);
  const daysInMonth = weeks.flat().filter((day) => day !== null);

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-label="日付を選ぶ"
      closedby="any"
      onClose={onClose}
    >
      <div className={styles.header}>
        <button
          type="button"
          className={buttonStyles.outline}
          aria-label="前の月"
          onClick={() => move(addDays(daysInMonth[0] ?? cursor, -1))}
        >
          ‹
        </button>
        <p aria-live="polite">{formatMonth(cursor)}</p>
        <button
          type="button"
          className={buttonStyles.outline}
          aria-label="次の月"
          onClick={() => move(addDays(daysInMonth.at(-1) ?? cursor, 1))}
        >
          ›
        </button>
      </div>
      <table className={styles.days}>
        <thead>
          <tr>
            {WEEKDAYS.map((weekday) => (
              <th key={weekday} scope="col">
                {weekday}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week.find((day) => day !== null)}>
              {WEEKDAYS.map((weekday, index) => {
                const day = week[index];
                return (
                  <td key={weekday}>
                    {day && (
                      <button
                        type="button"
                        tabIndex={day === cursor ? 0 : -1}
                        aria-label={formatDate(day)}
                        aria-pressed={day === date}
                        aria-current={day === today ? 'date' : undefined}
                        onClick={() => select(day)}
                        onKeyDown={handleKeyDown}
                      >
                        <span>{Number(day.slice(8))}</span>
                      </button>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className={styles.footer}>
        {hasToday && (
          <button type="button" className={buttonStyles.outline} onClick={() => select(null)}>
            今日
          </button>
        )}
        <button type="button" className={buttonStyles.outline} onClick={close}>
          閉じる
        </button>
      </div>
    </dialog>
  );
}

function focusCursor(dialog: HTMLDialogElement): void {
  dialog.querySelector<HTMLElement>('td > [tabindex="0"]')?.focus();
}
