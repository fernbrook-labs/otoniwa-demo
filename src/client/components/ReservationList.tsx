import type { Reservation } from '../../shared/api.ts';
import { formatDate } from '../../shared/datetime.ts';
import { useFocusFallback } from '../focus.ts';
import { openPanel } from '../router.tsx';
import { STATUS_NAMES } from '../status.ts';
import statusStyles from '../styles/status.module.css';
import styles from './ReservationList.module.css';

/** 検索で見つかった予約の一覧。 */
export function ReservationList({ reservations }: { reservations: Reservation[] }) {
  return (
    <ol className={styles.list}>
      {reservations.map((reservation) => (
        <li key={reservation.number}>
          <ReservationButton reservation={reservation} />
        </li>
      ))}
    </ol>
  );
}

/** 予約の1件。押すと詳細を開く。 */
function ReservationButton({ reservation }: { reservation: Reservation }) {
  const { number, status, date, startTime, endTime, room, groupName } = reservation;
  // 詳細を開いている間に、条件に合わなくなることがある
  const ref = useFocusFallback<HTMLButtonElement>();
  return (
    <button
      ref={ref}
      type="button"
      id={number}
      className={`${styles.item} ${statusStyles[status]}`}
      aria-haspopup="dialog"
      onClick={(event) => openPanel(event.currentTarget, { name: 'reservation', number })}
    >
      <span className={styles.time}>
        <span>{formatDate(date)}</span>
        <span>
          {startTime} – {endTime}
        </span>
      </span>
      <span className={styles.number}>{number}</span>
      <span className={styles.name}>{`${room}室　${groupName}`}</span>
      <span className={styles.status}>{STATUS_NAMES[status]}</span>
    </button>
  );
}
