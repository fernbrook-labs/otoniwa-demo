import { type ReactNode, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { focusOn } from '../focus.ts';
import type { Operation } from '../operation.ts';
import { goBackInPanel } from '../router.tsx';
import buttonStyles from '../styles/button.module.css';
import guardStyles from '../styles/guard.module.css';
import { Confirmation } from './Confirmation.tsx';
import styles from './OperationForm.module.css';
import { OperationNotice } from './OperationNotice.tsx';

export interface OperationFormProps<T> {
  operation: Operation;
  /** 入力を終えて、確認しているところか */
  isConfirming: boolean;
  /** 開いているパネルの続きとして表示するか。最初の欄にフォーカスを移す */
  isContinued?: boolean;
  /** 開いている間に操作できなくなった理由。入力の代わりに出す。できる間は null */
  unavailable?: string | null;
  /** 確認の画面で、内容の前に置く文 */
  lead: string;
  /** 確定するボタンの文言 */
  label: string;
  /** 入力を確かめる。すべて正しければ、確定する内容を返す */
  check: () => T | null;
  /** 正しい入力でも、確認へ進めない理由。進めれば null */
  findObstacle?: (input: T) => string | null;
  /** 確認の段階に進める */
  onProceed: () => void;
  onSubmit: (input: T) => void;
  /** 競合したあとに、最新の状態を取り直す */
  onRefetch: () => void;
  /**
   * 入力の欄。serverErrors は、サーバーが正しくないとした項目の理由。欄を直したら onEdit を呼ぶ。
   * 取り直した内容を出すところには、フォーカスを移せるように tabIndex={-1} を付ける
   */
  fields: (serverErrors: Record<string, string>, onEdit: () => void) => ReactNode;
  /** 確認する内容 */
  children: (input: T) => ReactNode;
}

/** パネルの中の、入力から確定までの流れ。入力と操作の状態は、呼ぶ側で持つ。 */
export function OperationForm<T>(props: OperationFormProps<T>) {
  const { operation, isConfirming, isContinued, unavailable, lead, label, check } = props;
  const { findObstacle, onProceed, onSubmit, onRefetch, fields, children } = props;
  const { problem, dismiss } = operation;
  const [confirmed, setConfirmed] = useState<T | null>(null);
  const [obstacle, setObstacle] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (isContinued) focusOn(formRef.current, FIRST);
  }, [isContinued]);

  // 正しくない項目があれば、直せるように入力に戻す
  useEffect(() => {
    if (isConfirming && problem?.type === 'invalid_input') goBackInPanel();
  }, [isConfirming, problem]);

  const refetch = () => {
    onRefetch();
    focusOn(formRef.current, REFETCHED);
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

  if (isConfirming && confirmed !== null) {
    return (
      <Confirmation
        lead={lead}
        label={label}
        operation={operation}
        onSubmit={() => onSubmit(confirmed)}
      >
        {children(confirmed)}
      </Confirmation>
    );
  }

  // 最新の状態を取り直すまで、確認へ進ませない
  const isOutdated = problem?.type === 'conflict';
  // 取り直すまでと、結果が分からない間は、できるかどうかも決められない
  if (unavailable && !isOutdated && problem?.type !== 'unknown') {
    return <Unavailable reason={unavailable} />;
  }

  const serverErrors = problem?.type === 'invalid_input' ? problem.fields : null;
  return (
    <form
      ref={formRef}
      className={guardStyles.guarded}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (isOutdated) return;
        const input = flushSync(check);
        if (input === null || serverErrors) {
          focusOn(formRef.current, INVALID, REFETCHED);
          return;
        }
        const found = findObstacle?.(input) ?? null;
        setObstacle(found);
        if (found) return;
        setConfirmed(input);
        onProceed();
      }}
    >
      {fields(serverErrors ?? {}, () => {
        setObstacle(null);
        if (serverErrors) dismiss();
      })}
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

function Unavailable({ reason }: { reason: string }) {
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

/** 最初の欄、理由が出ている欄、取り直した内容、確認へ進むボタン。 */
const FIRST = 'button, input, select, textarea';
const INVALID = '[aria-describedby]';
const REFETCHED = '[tabindex="-1"]';
const SUBMIT = '[type="submit"]';
