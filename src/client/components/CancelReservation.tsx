import { useState } from 'react';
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
import { ReservationTarget } from './ReservationTarget.tsx';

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
            <ReservationTarget reservation={current} />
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
        <ReservationTarget reservation={current}>
          <dt>理由</dt>
          <dd className={detailStyles.multiline}>{confirmed}</dd>
        </ReservationTarget>
      )}
    </OperationForm>
  );
}
