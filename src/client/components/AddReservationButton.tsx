import styles from './AddReservationButton.module.css';

/** 予約の追加を始めるボタン。 */
export function AddReservationButton() {
  return (
    <button type="button" className={styles.button}>
      <span aria-hidden="true">＋</span>予約を追加
    </button>
  );
}
