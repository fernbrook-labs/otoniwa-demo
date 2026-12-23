import type { ReservationResponse } from '../../shared/api.ts';
import type { ReservationInput } from '../../shared/booking.ts';
import { addMinutes, formatDate } from '../../shared/datetime.ts';
import { formatPrice, priceOf } from '../../shared/rooms.ts';
import { refresh } from '../api.ts';
import type { ServerClock } from '../clock.ts';
import { useOperation } from '../operation.ts';
import { advancePanel } from '../router.tsx';
import detailStyles from '../styles/details.module.css';
import { LoadNotice } from './LoadNotice.tsx';
import { Panel } from './Panel.tsx';
import { ReservationEditor, showResult } from './ReservationEditor.tsx';
import { type InitialValues, useReservationForm } from './ReservationFields.tsx';

interface NewReservationPanelProps extends InitialValues {
  /** 入力を終えて、確認しているところか */
  isConfirming?: boolean;
  clock: ServerClock;
}

/** 予約を追加するパネル。条件から部屋を選び、内容を確認して登録する。 */
export function NewReservationPanel({
  clock,
  isConfirming = false,
  date,
  room,
  startTime,
}: NewReservationPanelProps) {
  return (
    <Panel title={isConfirming ? '予約内容の確認' : '予約を追加'}>
      {clock.now ? (
        <NewReservation
          initial={{ date, room, startTime }}
          isConfirming={isConfirming}
          now={clock.now}
        />
      ) : (
        <LoadNotice failed={clock.failed} loading={clock.loading} onRetry={clock.synchronize} />
      )}
    </Panel>
  );
}

interface NewReservationProps {
  initial: Pick<InitialValues, 'date' | 'room' | 'startTime'>;
  isConfirming: boolean;
  now: string;
}

function NewReservation({ initial, isConfirming, now }: NewReservationProps) {
  const form = useReservationForm(initial, now);
  const operation = useOperation<ReservationResponse>('/api/reservations', ({ reservation }) => {
    const { number, price } = reservation;
    const result = { title: `${number}を登録しました`, prices: [`料金 ${formatPrice(price)}`] };
    showResult(reservation, result, form.draft, now);
  });
  return (
    <ReservationEditor
      form={form}
      operation={operation}
      now={now}
      isConfirming={isConfirming}
      label="予約を確定"
      onProceed={() => advancePanel({ name: 'new-reservation', ...initial, isConfirming: true })}
      onSubmit={operation.submit}
      onRefetch={() => {
        refresh();
        operation.dismiss();
      }}
    >
      {(input) => <InputDetails input={input} />}
    </ReservationEditor>
  );
}

function InputDetails({ input }: { input: ReservationInput }) {
  const { date, startTime, durationMinutes, room, people, groupName, memo } = input;
  return (
    <dl className={detailStyles.details}>
      <dt>利用日時</dt>
      <dd>
        <span className={detailStyles.unbroken}>{formatDate(date)}</span>
        <span className={detailStyles.unbroken}>
          {startTime} – {addMinutes(startTime, durationMinutes)}
        </span>
      </dd>
      <dt>部屋</dt>
      <dd>{room}室</dd>
      <dt>人数</dt>
      <dd>{people}人</dd>
      <dt>団体名</dt>
      <dd>{groupName}</dd>
      <dt>メモ</dt>
      <dd className={detailStyles.multiline}>{memo || 'なし'}</dd>
      <dt>料金</dt>
      <dd className={detailStyles.price}>{formatPrice(priceOf(room, durationMinutes))}</dd>
    </dl>
  );
}
