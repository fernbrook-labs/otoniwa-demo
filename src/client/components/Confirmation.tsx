import { type ReactNode, useEffect, useRef } from 'react';
import type { Operation } from '../operation.ts';
import { goBackInPanel } from '../router.tsx';
import buttonStyles from '../styles/button.module.css';
import guardStyles from '../styles/guard.module.css';
import styles from './Confirmation.module.css';
import { OperationNotice } from './OperationNotice.tsx';

interface ConfirmationProps {
  /** 内容の前に置く文。確定できなかったあとも出しておくので、そのときも正しい文にする */
  lead: string;
  /** 確定するボタンの文言 */
  label: string;
  operation: Operation;
  onSubmit: () => void;
  /** 確かめる内容 */
  children: ReactNode;
}

/** パネルの中の、確認の段階。確定のボタンを押すまでは、何も保存しない。 */
export function Confirmation({ lead, label, operation, onSubmit, children }: ConfirmationProps) {
  const leadRef = useRef<HTMLParagraphElement>(null);
  const { pending, problem } = operation;
  // 競合したら、最新の状態を取り直すまで確定させない
  const isDisabled = pending !== null || problem?.type === 'conflict';

  useEffect(() => leadRef.current?.focus(), []);

  return (
    <>
      <p ref={leadRef} tabIndex={-1} className={styles.lead}>
        {lead}
      </p>
      <div className={guardStyles.guarded}>
        {children}
        <OperationNotice operation={operation} onRefetch={goBackInPanel} />
        <div className={styles.actions}>
          <button
            type="button"
            className={buttonStyles.outline}
            disabled={pending !== null}
            onClick={goBackInPanel}
          >
            戻る
          </button>
          {/* disabled では、待っている間にフォーカスを失う */}
          <button
            type="button"
            className={buttonStyles.primary}
            aria-disabled={isDisabled}
            onClick={() => {
              if (!isDisabled) onSubmit();
            }}
          >
            {pending === 'submit' ? '確定しています…' : label}
          </button>
        </div>
      </div>
    </>
  );
}
