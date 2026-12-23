import { useEffect, useRef, useState } from 'react';
import type {
  Reservation,
  ReservationContent,
  ReservationDetailResponse,
  ReservationResponse,
} from '../../shared/api.ts';
import {
  checkChangeable,
  contentOf,
  hasChanges,
  NO_CHANGES_ERROR,
  toContent,
} from '../../shared/changes.ts';
import { minutesBetween } from '../../shared/datetime.ts';
import { formatDifference, formatPrice } from '../../shared/rooms.ts';
import { useOperation } from '../operation.ts';
import { advancePanel, goBackInPanel } from '../router.tsx';
import buttonStyles from '../styles/button.module.css';
import detailStyles from '../styles/details.module.css';
import { ChangedItems } from './ChangedItems.tsx';
import styles from './ChangeReservation.module.css';
import { ReservationEditor, showResult } from './ReservationEditor.tsx';
import { type InitialValues, useReservationForm } from './ReservationFields.tsx';

interface ChangeReservationProps {
  /** 「変更」を押したときの予約 */
  reservation: Reservation;
  /** 予約を読み直す */
  reload: () => Promise<ReservationDetailResponse | null>;
  /** 入力を終えて、確認しているところか */
  isConfirming: boolean;
  now: string;
}

/** 予約の詳細から始める変更。いまの内容を直し、差額を確かめて確定する。 */
export function ChangeReservation(props: ChangeReservationProps) {
  const { reservation, reload, isConfirming, now } = props;
  // 差額は、この内容から計算して見せる。後ろで詳細が取り直されても、競合して再取得するまでは
  // 替えない。替えると、ほかの端末の変更に気づかずに上書きしてしまう
  const [current, setCurrent] = useState(reservation);
  const { number, version, price } = current;

  const form = useReservationForm(valuesOf(current), now, number);
  const operation = useOperation<ReservationResponse>(
    `/api/reservations/${number}/change`,
    ({ reservation: changed }) => {
      const result = {
        title: `${number}を変更しました`,
        prices: [
          `総額 ${formatPrice(changed.price)}`,
          `差額 ${formatDifference(changed.price - price)}`,
        ],
      };
      showResult(changed, result, form.draft, now);
    },
  );
  const { problem, submit, dismiss } = operation;

  const refetch = async () => {
    form.search.reload();
    const latest = await reload();
    // 読めなければ案内を残し、もう一度押せるようにする
    if (!latest) return;
    setCurrent(latest.reservation);
    dismiss();
  };

  const reason = checkChangeable(current, now);
  // 結果が分からない間は、確かめるためのボタンを残す
  if (reason && !isConfirming && problem?.type !== 'unknown') {
    return <Unchangeable reason={reason} />;
  }

  return (
    <ReservationEditor
      form={form}
      operation={operation}
      now={now}
      isConfirming={isConfirming}
      isContinued
      label="変更を確定"
      findObstacle={(input) =>
        hasChanges(contentOf(current), toContent(input)) ? null : NO_CHANGES_ERROR
      }
      onProceed={() =>
        advancePanel({ name: 'reservation', number, action: 'change', isConfirming: true })
      }
      onSubmit={(input) => submit({ ...input, expectedVersion: version })}
      onRefetch={refetch}
    >
      {(input) => <ChangeDetails before={current} after={toContent(input)} />}
    </ReservationEditor>
  );
}

/** 予約のいまの内容を、入力欄の初期値にする。 */
function valuesOf(reservation: Reservation): InitialValues {
  const { date, startTime, endTime, people, room, groupName, memo } = reservation;
  const durationMinutes = minutesBetween(startTime, endTime);
  return { date, startTime, durationMinutes, people, room, groupName, memo };
}

interface ChangeDetailsProps {
  before: Reservation;
  after: ReservationContent;
}

/** 確認の画面に出す、変わる項目と、差額と、変更後の総額。 */
function ChangeDetails({ before, after }: ChangeDetailsProps) {
  return (
    <dl className={`${detailStyles.details} ${styles.details}`}>
      <dt>予約番号</dt>
      <dd>{before.number}</dd>
      <ChangedItems before={before} after={after} />
      <dt>差額</dt>
      <dd className={detailStyles.price}>{formatDifference(after.price - before.price)}</dd>
      <dt>変更後の総額</dt>
      <dd className={detailStyles.price}>{formatPrice(after.price)}</dd>
    </dl>
  );
}

/** 開いている間に変更できなくなったときの、入力の代わりの案内。 */
function Unchangeable({ reason }: { reason: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <>
      <p role="alert" className={styles.reason}>
        {reason}
      </p>
      <button ref={ref} type="button" className={buttonStyles.outline} onClick={goBackInPanel}>
        詳細に戻る
      </button>
    </>
  );
}
