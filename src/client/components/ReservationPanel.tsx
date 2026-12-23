import { useEffect, useRef } from 'react';
import type {
  Reservation,
  ReservationChanges,
  ReservationDetailResponse,
  ReservationEventType,
} from '../../shared/api.ts';
import { checkCancellable } from '../../shared/cancellation.ts';
import { checkChangeable } from '../../shared/changes.ts';
import { formatClock, formatDateTime } from '../../shared/datetime.ts';
import { PAYMENT_METHOD_NAMES } from '../../shared/payment.ts';
import { formatPrice } from '../../shared/rooms.ts';
import { type ApiResult, useApi } from '../api.ts';
import type { ServerClock } from '../clock.ts';
import { focusTop, useFocusFallback } from '../focus.ts';
import { advancePanel, type ReservationAction } from '../router.tsx';
import { STATUS_NAMES } from '../status.ts';
import buttonStyles from '../styles/button.module.css';
import detailStyles from '../styles/details.module.css';
import statusStyles from '../styles/status.module.css';
import { CancelReservation } from './CancelReservation.tsx';
import { ChangedItem, ChangedItems } from './ChangedItems.tsx';
import { ChangeReservation } from './ChangeReservation.tsx';
import { LoadNotice } from './LoadNotice.tsx';
import { Panel } from './Panel.tsx';
import styles from './ReservationPanel.module.css';
import { TimeRangeText } from './TimeRangeText.tsx';

const EVENT_NAMES: Record<ReservationEventType, string> = {
  created: '作成',
  changed: '変更',
  cancelled: 'キャンセル',
  checked_in: '入室',
  settled: '精算',
};

/** 詳細から始める操作。ボタンの文言、始められない理由、入力と確認の見出し。 */
const ACTIONS: {
  action: ReservationAction;
  label: string;
  check: (reservation: Reservation, now: string) => string | null;
  titles: [input: string, confirmation: string];
}[] = [
  {
    action: 'change',
    label: '変更',
    check: checkChangeable,
    titles: ['予約を変更', '変更内容の確認'],
  },
  {
    action: 'cancel',
    label: 'キャンセル',
    check: checkCancellable,
    titles: ['予約をキャンセル', 'キャンセルの確認'],
  },
];

interface ReservationPanelProps {
  number: string;
  /** 詳細から始めた操作。なければ、詳細を表示する */
  action?: ReservationAction;
  /** 入力を終えて、確認しているところか */
  isConfirming?: boolean;
  clock: ServerClock;
}

/** 予約の詳細と、そこから始める操作。内容と操作履歴を、開くたびにサーバーから読む。 */
export function ReservationPanel(props: ReservationPanelProps) {
  const { number, action, isConfirming = false, clock } = props;
  const detail = useApi<ReservationDetailResponse>(`/api/reservations/${number}`);
  const { data, reload } = detail;

  // 操作をやめて戻ったら、続きから操作できるようにする。結果が分からなかった操作が
  // 反映されていれば見えるように、内容も取り直す
  const previousAction = useRef(action);
  useEffect(() => {
    if (previousAction.current && !action) {
      const button = document.getElementById(idOf(previousAction.current));
      if (button) button.focus();
      else focusTop();
      reload();
    }
    previousAction.current = action;
  }, [action, reload]);

  const titles = ACTIONS.find((item) => item.action === action)?.titles;
  const ActionForm = action === 'cancel' ? CancelReservation : ChangeReservation;
  return (
    <Panel title={titles ? titles[isConfirming ? 1 : 0] : '予約の詳細'}>
      {action && data && clock.now ? (
        <ActionForm
          reservation={data.reservation}
          reload={reload}
          isConfirming={isConfirming}
          now={clock.now}
        />
      ) : (
        <Detail {...detail} now={clock.now} />
      )}
    </Panel>
  );
}

type DetailProps = ApiResult<ReservationDetailResponse> & { now: string | null };

function Detail({ data, failed, loading, reload, now }: DetailProps) {
  const actions = ACTIONS.filter(({ check }) => data && now && !check(data.reservation, now));
  return (
    <>
      {(!data || failed) && (
        <LoadNotice failed={failed} loading={loading} stale={data !== undefined} onRetry={reload} />
      )}
      {data && (
        <>
          <Fields reservation={data.reservation} />
          {actions.length > 0 && (
            <div className={styles.actions}>
              {actions.map(({ action, label }) => (
                <ActionButton
                  key={action}
                  number={data.reservation.number}
                  action={action}
                  label={label}
                />
              ))}
            </div>
          )}
          <History {...data} />
        </>
      )}
    </>
  );
}

interface ActionButtonProps {
  number: string;
  action: ReservationAction;
  label: string;
}

/** 詳細から操作を始めるボタン。 */
function ActionButton({ number, action, label }: ActionButtonProps) {
  // 開いている間に、時刻やほかの端末の操作で、できなくなることがある
  const ref = useFocusFallback<HTMLButtonElement>();
  return (
    <button
      ref={ref}
      type="button"
      id={idOf(action)}
      className={buttonStyles.outline}
      onClick={() => advancePanel({ name: 'reservation', number, action })}
    >
      {label}
    </button>
  );
}

function idOf(action: ReservationAction): string {
  return `action-${action}`;
}

function Fields({ reservation }: { reservation: Reservation }) {
  const { status, paymentMethod, settledAt, cancelReason } = reservation;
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
        <TimeRangeText {...reservation} />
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
        {events.map(({ id, type, occurredAt, changes }) => (
          <li key={id}>
            <span className={styles.occurredAt}>{formatClock(occurredAt)}</span>
            <span>{EVENT_NAMES[type]}</span>
            {type === 'settled' && <span>{describePayment(reservation)}</span>}
            {changes && <Changes {...changes} />}
            {type === 'cancelled' && (
              <dl className={styles.more}>
                <dt>理由</dt>
                <dd className={detailStyles.multiline}>{reservation.cancelReason}</dd>
              </dl>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** 変更の履歴に添える、変わった項目の前後の値。 */
function Changes({ before, after }: ReservationChanges) {
  return (
    <dl className={styles.more}>
      <ChangedItems before={before} after={after} />
      {before.price !== after.price && (
        <ChangedItem
          name="料金"
          before={formatPrice(before.price)}
          after={formatPrice(after.price)}
        />
      )}
    </dl>
  );
}

/** 「現金 3,000円」。精算のあとは変わらないので、履歴にも予約の値を使う。 */
function describePayment({ paymentMethod, price }: Reservation): string {
  return `${paymentMethod ? PAYMENT_METHOD_NAMES[paymentMethod] : ''} ${formatPrice(price)}`;
}
