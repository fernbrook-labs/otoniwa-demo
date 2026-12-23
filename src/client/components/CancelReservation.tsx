import { type ReactNode, useState } from 'react';
import type { Reservation } from '../../shared/api.ts';
import {
  CANCEL_REASON_LENGTH,
  checkCancellable,
  parseCancelReason,
} from '../../shared/cancellation.ts';
import { formatTimeRange } from '../../shared/datetime.ts';
import { trimText } from '../../shared/text.ts';
import { type ReservationActionProps, useReservationOperation } from '../action.ts';
import { showNotice } from '../notice.ts';
import { advancePanel, completePanel } from '../router.tsx';
import detailStyles from '../styles/details.module.css';
import styles from './CancelReservation.module.css';
import { TextField } from './Field.tsx';
import { OperationForm } from './OperationForm.tsx';
import { TimeRangeText } from './TimeRangeText.tsx';

/** 予約のキャンセル。理由を入力し、対象の予約を確かめて確定する。 */
export function CancelReservation(props: ReservationActionProps) {
  const { number } = props.reservation;
  const [text, setText] = useState('');
  // 理由の誤りは、確認へ進もうとしたときから出す
  const [isChecked, setIsChecked] = useState(false);
  const { reason, error } = parseCancelReason(text);
  const operation = useReservationOperation('cancel', props, (cancelled) => {
    completePanel(() =>
      showNotice({
        title: `${number}をキャンセルしました`,
        details: [`${cancelled.room}室`, formatTimeRange(cancelled)],
        // 応答が届かないまま理由を直しても、先に届いた理由のほうが残っている
        ...(cancelled.cancelReason !== trimText(text) && {
          warning: '理由は、入力を直す前のものです。',
        }),
      }),
    );
  });
  const { current, submit, refetch } = operation;

  return (
    <OperationForm
      operation={operation}
      isConfirming={props.isConfirming}
      isContinued
      unavailable={checkCancellable(current)}
      lead="キャンセルを確定すると、元に戻せません。"
      label="キャンセルを確定"
      check={() => {
        setIsChecked(true);
        return reason;
      }}
      onProceed={() =>
        advancePanel({ name: 'reservation', number, action: 'cancel', isConfirming: true })
      }
      onSubmit={(confirmed) => submit({ reason: confirmed })}
      onRefetch={refetch}
      fields={(serverErrors, onEdit) => (
        <>
          <div tabIndex={-1} className={styles.target}>
            <Target reservation={current} />
          </div>
          <TextField
            label={`キャンセルの理由（必須・${CANCEL_REASON_LENGTH}文字まで）`}
            error={serverErrors.reason ?? (isChecked && error ? error : undefined)}
            value={text}
            onChange={(value) => {
              setText(value);
              onEdit();
            }}
            multiline
          />
        </>
      )}
    >
      {(confirmed) => (
        <Target reservation={current}>
          <dt>理由</dt>
          <dd className={detailStyles.multiline}>{confirmed}</dd>
        </Target>
      )}
    </OperationForm>
  );
}

interface TargetProps {
  reservation: Reservation;
  /** 続けて並べる項目 */
  children?: ReactNode;
}

/** どの予約かが分かる項目。 */
function Target({ reservation, children }: TargetProps) {
  return (
    <dl className={detailStyles.details}>
      <dt>予約番号</dt>
      <dd>{reservation.number}</dd>
      <dt>利用日時</dt>
      <dd>
        <TimeRangeText {...reservation} />
      </dd>
      <dt>部屋</dt>
      <dd>{reservation.room}室</dd>
      <dt>団体名</dt>
      <dd>{reservation.groupName}</dd>
      {children}
    </dl>
  );
}
