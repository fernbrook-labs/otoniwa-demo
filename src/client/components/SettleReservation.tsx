import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { PAYMENT_METHODS, type PaymentMethod } from '../../shared/api.ts';
import {
  describePayment,
  PAYMENT_METHOD_ERROR,
  PAYMENT_METHOD_NAMES,
} from '../../shared/payment.ts';
import { formatPrice } from '../../shared/rooms.ts';
import { type ReservationActionProps, useReservationOperation } from '../action.ts';
import { showNotice } from '../notice.ts';
import { completePanel } from '../router.tsx';
import detailStyles from '../styles/details.module.css';
import { Confirmation } from './Confirmation.tsx';
import { Choice, ChoiceField } from './Field.tsx';
import { ReservationTarget } from './ReservationTarget.tsx';

/** 予約の精算。支払方法を選び、請求額を確かめて確定する。 */
export function SettleReservation(props: ReservationActionProps) {
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  // 選んでいないことは、確定しようとしたときから知らせる
  const [isChecked, setIsChecked] = useState(false);
  const fieldRef = useRef<HTMLFieldSetElement>(null);
  const operation = useReservationOperation('settle', props, (settled) => {
    completePanel(() =>
      showNotice({
        title: `${settled.number}を精算しました`,
        details: [describePayment(settled), `${settled.room}室`],
        // 応答が届かないまま選び直しても、先に届いた支払方法のほうが残っている
        ...(settled.paymentMethod !== method && {
          warning: '支払方法は、選び直す前のものです。',
        }),
      }),
    );
  });
  const { current, pending, problem, submit, dismiss } = operation;
  const serverError = problem?.type === 'invalid_input' ? problem.fields.paymentMethod : undefined;

  return (
    <Confirmation
      lead="精算を確定すると、元に戻せません。"
      label="精算を確定"
      operation={operation}
      onSubmit={() => {
        if (method) {
          submit({ paymentMethod: method });
          return;
        }
        flushSync(() => setIsChecked(true));
        fieldRef.current?.focus();
      }}
    >
      <ReservationTarget reservation={current}>
        <dt>請求額</dt>
        <dd className={detailStyles.price}>{formatPrice(current.price)}</dd>
      </ReservationTarget>
      <ChoiceField
        ref={fieldRef}
        label="支払方法"
        error={isChecked && !method ? PAYMENT_METHOD_ERROR : serverError}
        disabled={pending !== null}
      >
        {PAYMENT_METHODS.map((value) => (
          <Choice
            key={value}
            name="paymentMethod"
            value={value}
            checked={value === method}
            onSelect={() => {
              setMethod(value);
              if (serverError) dismiss();
            }}
          >
            {PAYMENT_METHOD_NAMES[value]}
          </Choice>
        ))}
      </ChoiceField>
    </Confirmation>
  );
}
