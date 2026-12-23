import { type ReactNode, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Reservation } from '../../shared/api.ts';
import type { ReservationInput } from '../../shared/booking.ts';
import { contentOf, hasChanges, toContent } from '../../shared/changes.ts';
import { formatMonthDay } from '../../shared/datetime.ts';
import { trimText } from '../../shared/text.ts';
import { showLedger } from '../date.ts';
import { focusOn } from '../focus.ts';
import { showNotice } from '../notice.ts';
import type { Operation } from '../operation.ts';
import { completePanel, goBackInPanel } from '../router.tsx';
import buttonStyles from '../styles/button.module.css';
import guardStyles from '../styles/guard.module.css';
import { Confirmation } from './Confirmation.tsx';
import { OperationNotice } from './OperationNotice.tsx';
import styles from './ReservationEditor.module.css';
import { type Draft, ReservationFields, type ReservationForm } from './ReservationFields.tsx';

interface ReservationEditorProps {
  form: ReservationForm;
  operation: Operation;
  now: string;
  /** 入力を終えて、確認しているところか */
  isConfirming: boolean;
  /** 開いているパネルの続きとして表示するか。最初の欄にフォーカスを移す */
  isContinued?: boolean;
  /** 確定するボタンの文言 */
  label: string;
  /** 正しい入力でも、確認へ進めない理由。進めれば null */
  findObstacle?: (input: ReservationInput) => string | null;
  /** 確認の段階に進める */
  onProceed: () => void;
  onSubmit: (input: ReservationInput) => void;
  /** 競合したあとに、最新の状態を取り直す */
  onRefetch: () => void;
  /** 確認する内容 */
  children: (input: ReservationInput) => ReactNode;
}

/** 予約の入力から確定まで。登録と変更で共用する。 */
export function ReservationEditor(props: ReservationEditorProps) {
  const { form, operation, now, isConfirming, isContinued, label } = props;
  const { findObstacle, onProceed, onSubmit, onRefetch, children } = props;
  const { problem, dismiss } = operation;
  const [confirmed, setConfirmed] = useState<ReservationInput | null>(null);
  const [obstacle, setObstacle] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (isContinued) focusOn(formRef.current, DATE);
  }, [isContinued]);

  // 正しくない項目があれば、直せるように入力に戻す
  useEffect(() => {
    if (isConfirming && problem?.type === 'invalid_input') goBackInPanel();
  }, [isConfirming, problem]);

  const refetch = () => {
    onRefetch();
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
        label={label}
        operation={operation}
        onSubmit={() => onSubmit(confirmed)}
      >
        {children(confirmed)}
      </Confirmation>
    );
  }

  const serverErrors = problem?.type === 'invalid_input' ? problem.fields : null;
  // 最新の状態を取り直すまで、確認へ進ませない
  const isOutdated = problem?.type === 'conflict';
  return (
    <form
      ref={formRef}
      className={guardStyles.guarded}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (isOutdated) return;
        const input = flushSync(form.check);
        if (!input || serverErrors) {
          focusOn(formRef.current, INVALID, ROOMS);
          return;
        }
        const found = findObstacle?.(input) ?? null;
        setObstacle(found);
        if (found) return;
        setConfirmed(input);
        onProceed();
      }}
    >
      <ReservationFields
        form={form}
        errors={{ ...form.errors, ...serverErrors }}
        now={now}
        onChange={(changes) => {
          form.change(changes);
          setObstacle(null);
          if (serverErrors) dismiss();
        }}
      />
      <OperationNotice operation={operation} onRefetch={refetch} />
      {obstacle && (
        <p role="alert" className={styles.obstacle}>
          {obstacle}
        </p>
      )}
      <button
        type="submit"
        className={`${buttonStyles.primary} ${styles.submit}`}
        aria-disabled={isOutdated}
      >
        確認へ進む
      </button>
    </form>
  );
}

/** 利用日の欄、理由が出ている欄、部屋の欄、確認へ進むボタン。 */
const DATE = 'button';
const INVALID = '[aria-describedby]';
const ROOMS = 'fieldset';
const SUBMIT = '[type="submit"]';

interface Result {
  /** 「R0008を登録しました」など */
  title: string;
  /** 知らせに添える料金 */
  prices: string[];
}

/** 確定できたら、パネルを閉じて、その日の台帳で知らせる。draft は、いまの入力。 */
export function showResult(
  reservation: Reservation,
  { title, prices }: Result,
  draft: Draft,
  now: string,
): void {
  const { room, date, startTime, endTime } = reservation;
  completePanel(() => {
    showLedger(date, now.slice(0, 10));
    showNotice({
      title,
      details: [...prices, `${room}室`, `${formatMonthDay(date)}${startTime} – ${endTime}`],
      // 応答が届かないまま入力を直しても、先に届いた内容のほうが反映されている
      ...(!isSameContent(reservation, draft) && { warning: '入力を直す前の内容です。' }),
    });
  });
}

function isSameContent(reservation: Reservation, draft: Draft): boolean {
  const input = {
    ...draft,
    // 登録できたあとに空室を取り直すと、その部屋は候補から外れて、選んでいない状態になる
    room: draft.room ?? reservation.room,
    groupName: trimText(draft.groupName),
    memo: trimText(draft.memo),
  };
  return !hasChanges(contentOf(reservation), toContent(input));
}
