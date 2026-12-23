import { useFocusFallback } from '../focus.ts';
import { openPanel } from '../router.tsx';
import styles from './AddReservationButton.module.css';

interface AddReservationButtonProps {
  id: string;
  /** 引き継ぐ日付。決まるまでは null */
  date: string | null;
}

/** 予約の追加を始めるボタン。 */
export function AddReservationButton({ id, date }: AddReservationButtonProps) {
  // 予約がない日の画面のボタンは、予約を登録するとなくなる
  const ref = useFocusFallback<HTMLButtonElement>();
  return (
    <button
      ref={ref}
      type="button"
      id={id}
      className={styles.button}
      aria-haspopup="dialog"
      disabled={date === null}
      onClick={(event) => {
        if (date) openPanel(event.currentTarget, { name: 'new-reservation', date });
      }}
    >
      <span aria-hidden="true">＋</span>予約を追加
    </button>
  );
}
