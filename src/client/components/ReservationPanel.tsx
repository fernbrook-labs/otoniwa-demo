import { type ComponentType, type ReactNode, useEffect, useRef } from 'react';
import type {
  Reservation,
  ReservationChanges,
  ReservationDetailResponse,
  ReservationEventType,
} from '../../shared/api.ts';
import { checkCancellable } from '../../shared/cancellation.ts';
import { checkChangeable } from '../../shared/changes.ts';
import { checkCheckInable } from '../../shared/check-in.ts';
import { formatClock, formatDateTime } from '../../shared/datetime.ts';
import { checkSettleable, describePayment, PAYMENT_METHOD_NAMES } from '../../shared/payment.ts';
import { formatPrice } from '../../shared/rooms.ts';
import type { ReservationActionProps } from '../action.ts';
import { type ApiResult, useApi } from '../api.ts';
import type { ServerClock } from '../clock.ts';
import { focusTop, useFocusFallback } from '../focus.ts';
import { advancePanel, type PanelState, type ReservationAction } from '../router.tsx';
import { STATUS_NAMES } from '../status.ts';
import buttonStyles from '../styles/button.module.css';
import detailStyles from '../styles/details.module.css';
import statusStyles from '../styles/status.module.css';
import { CancelReservation } from './CancelReservation.tsx';
import { ChangedItem, ChangedItems } from './ChangedItems.tsx';
import { ChangeReservation } from './ChangeReservation.tsx';
import { CheckInReservation } from './CheckInReservation.tsx';
import { LoadNotice } from './LoadNotice.tsx';
import { Panel } from './Panel.tsx';
import styles from './ReservationPanel.module.css';
import { SettleReservation } from './SettleReservation.tsx';
import { TimeRangeText } from './TimeRangeText.tsx';

const EVENT_NAMES: Record<ReservationEventType, string> = {
  created: '作成',
  changed: '変更',
  cancelled: 'キャンセル',
  checked_in: '入室',
  settled: '精算',
};

/** 詳細から始める操作。 */
interface Action {
  name: ReservationAction;
  /** 詳細に出すボタンの文言 */
  label: string;
  /** 次にすることとして、目立たせるか */
  isPrimary?: boolean;
  /** 始められない理由。始められれば null */
  check: (reservation: Reservation, now: string, unsettled: Reservation | null) => string | null;
  /** 入力と確認の見出し。1つの画面で済む操作は、その見出しだけ */
  titles: [string, string?];
  Form: ComponentType<ReservationActionProps>;
}

const ACTIONS: Action[] = [
  {
    name: 'check-in',
    label: '入室',
    isPrimary: true,
    check: checkCheckInable,
    titles: ['入室の確認'],
    Form: CheckInReservation,
  },
  {
    name: 'settle',
    label: '精算',
    isPrimary: true,
    check: checkSettleable,
    titles: ['精算'],
    Form: SettleReservation,
  },
  {
    name: 'change',
    label: '変更',
    check: checkChangeable,
    titles: ['予約を変更', '変更内容の確認'],
    Form: ChangeReservation,
  },
  {
    name: 'cancel',
    label: 'キャンセル',
    check: checkCancellable,
    titles: ['予約をキャンセル', 'キャンセルの確認'],
    Form: CancelReservation,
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

  const current = ACTIONS.find(({ name }) => name === action);
  return (
    <Panel title={current?.titles[isConfirming ? 1 : 0] ?? '予約の詳細'}>
      {current && data && clock.now ? (
        <current.Form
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
  return (
    <>
      {(!data || failed) && (
        <LoadNotice failed={failed} loading={loading} stale={data !== undefined} onRetry={reload} />
      )}
      {data && (
        <>
          <Fields reservation={data.reservation} />
          {now && <Actions {...data} now={now} />}
          <History {...data} />
        </>
      )}
    </>
  );
}

/** いまできる操作のボタン。予約済なら、入室にできない理由も出す。 */
function Actions({ reservation, unsettled, now }: ReservationDetailResponse & { now: string }) {
  const { number, status } = reservation;
  const actions = ACTIONS.filter(({ check }) => !check(reservation, now, unsettled));
  const checkInError = status === 'reserved' && checkCheckInable(reservation, now, unsettled);
  return (
    <>
      {checkInError && (
        <div className={styles.guide}>
          <p>{checkInError}</p>
          {/* 時刻は合っていて、先の精算だけが残っているとき */}
          {unsettled && !checkCheckInable(reservation, now, null) && (
            <AdvanceButton to={{ name: 'reservation', number: unsettled.number }}>
              {unsettled.number}の詳細を開く
            </AdvanceButton>
          )}
        </div>
      )}
      {actions.length > 0 && (
        <div className={styles.actions}>
          {actions.map(({ name, label, isPrimary }) => (
            <AdvanceButton
              key={name}
              id={idOf(name)}
              isPrimary={isPrimary}
              to={{ name: 'reservation', number, action: name }}
            >
              {label}
            </AdvanceButton>
          ))}
        </div>
      )}
    </>
  );
}

interface AdvanceButtonProps {
  id?: string;
  isPrimary?: boolean | undefined;
  /** 押したときに進む段階 */
  to: PanelState;
  children: ReactNode;
}

/** パネルの中の、次の段階に進むボタン。 */
function AdvanceButton({ id, isPrimary, to, children }: AdvanceButtonProps) {
  // 開いている間に、時刻やほかの端末の操作で、できなくなることがある
  const ref = useFocusFallback<HTMLButtonElement>();
  return (
    <button
      ref={ref}
      type="button"
      id={id}
      className={isPrimary ? buttonStyles.primary : buttonStyles.outline}
      onClick={() => advancePanel(to)}
    >
      {children}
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
            {/* 精算のあとは変わらないので、予約の値を使う */}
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
