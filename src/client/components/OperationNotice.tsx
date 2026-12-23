import type { Operation } from '../operation.ts';
import buttonStyles from '../styles/button.module.css';
import styles from './OperationNotice.module.css';

interface OperationNoticeProps {
  operation: Operation;
  /** 競合したあとに、最新の内容を取り直す */
  onRefetch: () => void;
}

/** 確定できなかったときの案内。正しくない項目の理由は、欄のほうに出す。 */
export function OperationNotice({ operation, onRefetch }: OperationNoticeProps) {
  const { pending, problem, check } = operation;
  if (!problem || problem.type === 'invalid_input') return null;
  return (
    <div className={styles.notice}>
      <p role="alert">
        {problem.type === 'conflict' ? (
          problem.message
        ) : problem.type === 'unknown' ? (
          <>
            <span>結果を確認できません。</span>
            <span>最新の状態を確認してください</span>
          </>
        ) : (
          <>
            <span>この操作は、まだ反映されていません。</span>
            <span>もう一度確定してください。</span>
          </>
        )}
      </p>
      {problem.type === 'conflict' ? (
        <button type="button" className={buttonStyles.outline} onClick={onRefetch}>
          最新の状態を再取得
        </button>
      ) : (
        // 確かめている間も、そのあとも残して、フォーカスを失わないようにする
        <button
          type="button"
          className={buttonStyles.outline}
          aria-disabled={pending !== null}
          onClick={check}
        >
          {pending === 'check' ? '確認しています…' : '最新の状態を確認'}
        </button>
      )}
    </div>
  );
}
