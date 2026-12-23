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
  const { problem, check } = operation;
  if (!problem || problem.type === 'invalid_input') return null;
  return (
    <div role="alert" className={styles.notice}>
      {problem.type === 'conflict' && (
        <>
          <p>{problem.message}</p>
          <button type="button" className={buttonStyles.outline} onClick={onRefetch}>
            最新の状態を再取得
          </button>
        </>
      )}
      {problem.type === 'unknown' && (
        <>
          <p>
            <span>結果を確認できません。</span>
            <span>最新の状態を確認してください</span>
          </p>
          <button type="button" className={buttonStyles.outline} onClick={check}>
            最新の状態を確認
          </button>
        </>
      )}
      {problem.type === 'not_applied' && (
        <p>
          <span>この操作は、まだ反映されていません。</span>
          <span>もう一度確定してください。</span>
        </p>
      )}
    </div>
  );
}
