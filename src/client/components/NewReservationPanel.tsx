import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Reservation, ReservationResponse } from '../../shared/api.ts';
import type { ReservationInput } from '../../shared/booking.ts';
import { addMinutes, formatDate, formatMonthDay } from '../../shared/datetime.ts';
import { formatPrice, priceOf } from '../../shared/rooms.ts';
import { trimText } from '../../shared/text.ts';
import { refresh } from '../api.ts';
import type { ServerClock } from '../clock.ts';
import { pathWithDate } from '../date.ts';
import { showNotice } from '../notice.ts';
import { useOperation } from '../operation.ts';
import { advancePanel, closePanel, goBackInPanel, navigate } from '../router.tsx';
import buttonStyles from '../styles/button.module.css';
import detailStyles from '../styles/details.module.css';
import { Confirmation } from './Confirmation.tsx';
import { LoadNotice } from './LoadNotice.tsx';
import styles from './NewReservationPanel.module.css';
import { OperationNotice } from './OperationNotice.tsx';
import { Panel } from './Panel.tsx';
import {
  type Draft,
  type InitialValues,
  ReservationFields,
  useReservationForm,
} from './ReservationFields.tsx';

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
  initial: InitialValues;
  isConfirming: boolean;
  now: string;
}

function NewReservation({ initial, isConfirming, now }: NewReservationProps) {
  const form = useReservationForm(initial, now);
  const [confirmed, setConfirmed] = useState<ReservationInput | null>(null);
  const operation = useOperation<ReservationResponse>('/api/reservations', ({ reservation }) => {
    const { number, room, date, startTime, endTime, price } = reservation;
    closePanel(() => {
      navigate(pathWithDate('/', date, now.slice(0, 10)), { replace: true });
      showNotice({
        title: `${number}を登録しました`,
        details: [
          `料金 ${formatPrice(price)}`,
          `${room}室`,
          `${formatMonthDay(date)}${startTime} – ${endTime}`,
        ],
        // 応答が届かないまま入力を直しても、先に届いた内容のほうが登録されている
        ...(!isSameContent(reservation, form.draft) && {
          warning: '入力を直す前の内容です。',
        }),
      });
    });
  });
  const { problem, dismiss } = operation;
  const formRef = useRef<HTMLFormElement>(null);

  // 正しくない項目があれば、直せるように入力に戻す
  useEffect(() => {
    if (isConfirming && problem?.type === 'invalid_input') goBackInPanel();
  }, [isConfirming, problem]);

  /** 競合したあとに、空いている部屋を取り直す。 */
  const refetch = () => {
    refresh();
    dismiss();
    focusOn(formRef.current, ROOMS);
  };

  // 「戻る」でもブラウザの「戻る」でも、確認から入力に戻ったら、続きから操作できるようにする
  const wasConfirming = useRef(isConfirming);
  useEffect(() => {
    if (wasConfirming.current && !isConfirming) {
      if (problem?.type === 'conflict') refetch();
      else focusOn(formRef.current, INVALID, SUBMIT);
    }
    wasConfirming.current = isConfirming;
  });

  if (isConfirming && confirmed) {
    return (
      <Confirmation
        lead="この内容でよければ、確定してください。"
        label="予約を確定"
        operation={operation}
        onSubmit={() => operation.submit(confirmed)}
      >
        <InputDetails input={confirmed} />
      </Confirmation>
    );
  }

  const serverErrors = problem?.type === 'invalid_input' ? problem.fields : null;
  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const input = flushSync(form.check);
        if (!input || serverErrors) {
          focusOn(formRef.current, INVALID, ROOMS);
          return;
        }
        setConfirmed(input);
        advancePanel({ name: 'new-reservation', ...initial, isConfirming: true });
      }}
    >
      <ReservationFields
        form={form}
        errors={{ ...form.errors, ...serverErrors }}
        now={now}
        onChange={(changes) => {
          form.change(changes);
          if (serverErrors) dismiss();
        }}
      />
      <OperationNotice operation={operation} onRefetch={refetch} />
      <button type="submit" className={`${buttonStyles.primary} ${styles.submit}`}>
        確認へ進む
      </button>
    </form>
  );
}

/** 理由が出ている欄、部屋の欄、確認へ進むボタン。 */
const INVALID = '[aria-describedby]';
const ROOMS = 'fieldset';
const SUBMIT = '[type="submit"]';

/** 先に書いたものから探して、最初に見つかったものにフォーカスを移す。 */
function focusOn(form: HTMLFormElement | null, ...selectors: string[]): void {
  for (const selector of selectors) {
    const element = form?.querySelector<HTMLElement>(selector);
    if (element) {
      element.focus();
      return;
    }
  }
}

/** 登録された内容が、いまの入力と同じか。 */
function isSameContent(reservation: Reservation, draft: Draft): boolean {
  return (
    // 登録できたあとに空室を取り直すと、その部屋は候補から外れて、選んでいない状態になる
    (draft.room === null || reservation.room === draft.room) &&
    reservation.date === draft.date &&
    reservation.startTime === draft.startTime &&
    reservation.endTime === addMinutes(draft.startTime, draft.durationMinutes) &&
    reservation.people === draft.people &&
    reservation.groupName === trimText(draft.groupName) &&
    reservation.memo === trimText(draft.memo)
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
      <dd className={styles.price}>{formatPrice(priceOf(room, durationMinutes))}</dd>
    </dl>
  );
}
