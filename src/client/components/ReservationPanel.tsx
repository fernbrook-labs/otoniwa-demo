import type {
  Reservation,
  ReservationDetailResponse,
  ReservationEventType,
} from '../../shared/api.ts';
import { formatClock, formatDate, formatDateTime } from '../../shared/datetime.ts';
import { PAYMENT_METHOD_NAMES } from '../../shared/payment.ts';
import { formatPrice } from '../../shared/rooms.ts';
import { useApi } from '../api.ts';
import { STATUS_NAMES } from '../status.ts';
import detailStyles from '../styles/details.module.css';
import statusStyles from '../styles/status.module.css';
import { LoadNotice } from './LoadNotice.tsx';
import { Panel } from './Panel.tsx';
import styles from './ReservationPanel.module.css';

const EVENT_NAMES: Record<ReservationEventType, string> = {
  created: '作成',
  changed: '変更',
  cancelled: 'キャンセル',
  checked_in: '入室',
  settled: '精算',
};

/** 予約の詳細。内容と操作履歴を、開くたびにサーバーから読む。 */
export function ReservationPanel({ number }: { number: string }) {
  const { data, failed, loading, reload } = useApi<ReservationDetailResponse>(
    `/api/reservations/${number}`,
  );

  return (
    <Panel title="予約の詳細">
      {(!data || failed) && (
        <LoadNotice failed={failed} loading={loading} stale={data !== undefined} onRetry={reload} />
      )}
      {data && (
        <>
          <Fields reservation={data.reservation} />
          <History {...data} />
        </>
      )}
    </Panel>
  );
}

function Fields({ reservation }: { reservation: Reservation }) {
  const { status, startTime, endTime, paymentMethod, settledAt, cancelReason } = reservation;
  return (
    <dl className={detailStyles.details}>
      <dt>予約番号</dt>
      <dd>{reservation.number}</dd>
      <dt>状態</dt>
      <dd>
        <span className={`${styles.status} ${statusStyles[status]}`}>{STATUS_NAMES[status]}</span>
      </dd>
      <dt>利用日時</dt>
      <dd>
        <span className={detailStyles.unbroken}>{formatDate(reservation.date)}</span>
        <span className={detailStyles.unbroken}>
          {startTime} – {endTime}
        </span>
      </dd>
      <dt>部屋</dt>
      <dd>{reservation.room}室</dd>
      <dt>団体名</dt>
      <dd>{reservation.groupName}</dd>
      <dt>人数</dt>
      <dd>{reservation.people}人</dd>
      <dt>メモ</dt>
      <dd className={detailStyles.multiline}>{reservation.memo || 'なし'}</dd>
      <dt>料金</dt>
      <dd>{formatPrice(reservation.price)}</dd>
      {paymentMethod && (
        <>
          <dt>支払方法</dt>
          <dd>{PAYMENT_METHOD_NAMES[paymentMethod]}</dd>
        </>
      )}
      {settledAt && (
        <>
          <dt>精算日時</dt>
          <dd>{formatDateTime(settledAt)}</dd>
        </>
      )}
      {cancelReason && (
        <>
          <dt>キャンセルの理由</dt>
          <dd className={detailStyles.multiline}>{cancelReason}</dd>
        </>
      )}
    </dl>
  );
}

function History({ reservation, events }: ReservationDetailResponse) {
  return (
    <section className={styles.history}>
      <h3>操作履歴</h3>
      <ol aria-label="操作履歴">
        {events.map(({ id, type, occurredAt }) => (
          <li key={id}>
            <span className={styles.occurredAt}>{formatClock(occurredAt)}</span>
            <span>{EVENT_NAMES[type]}</span>
            {type === 'settled' && <span>{describePayment(reservation)}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** 「現金 3,000円」。精算のあとは変わらないので、履歴にも予約の値を使う。 */
function describePayment({ paymentMethod, price }: Reservation): string {
  return `${paymentMethod ? PAYMENT_METHOD_NAMES[paymentMethod] : ''} ${formatPrice(price)}`;
}
