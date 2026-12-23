import styles from './LoadNotice.module.css';

interface LoadNoticeProps {
  failed: boolean;
  loading: boolean;
  onRetry: () => void;
}

/** 内容を読み込むまでの表示。失敗したら、その場でやり直せるようにする。 */
export function LoadNotice({ failed, loading, onRetry }: LoadNoticeProps) {
  return (
    <div className={styles.notice}>
      <p role="status">
        {failed && !loading ? (
          '読み込めませんでした。サーバーが動いているか、ネットワークにつながっているかを確かめてください。'
        ) : (
          <span className={styles.loading}>読み込み中です…</span>
        )}
      </p>
      {/* やり直している間も残して、フォーカスを失わないようにする */}
      {failed && (
        <button type="button" className={styles.retry} onClick={onRetry}>
          もう一度読み込む
        </button>
      )}
    </div>
  );
}
