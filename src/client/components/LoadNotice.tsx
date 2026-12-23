import { useState } from 'react';
import buttonStyles from '../styles/button.module.css';
import styles from './LoadNotice.module.css';

interface LoadNoticeProps {
  failed: boolean;
  loading: boolean;
  /** 前に読み込んだ内容を、一緒に表示しているか */
  stale?: boolean;
  onRetry: () => void;
}

/** 内容を読み込むまでの表示。失敗したら、その場でやり直せるようにする。 */
export function LoadNotice({ failed, loading, stale = false, onRetry }: LoadNoticeProps) {
  // 自動の取り直しの間は、失敗の文を残す。変えると、取り直すたびにちらつき、読み上げも繰り返される
  const [isRetrying, setIsRetrying] = useState(false);
  if (isRetrying && !loading) setIsRetrying(false);

  return (
    <div className={styles.notice}>
      <p role="status">
        {failed && !isRetrying ? (
          <>
            {stale
              ? '最新の状態を読み込めませんでした。表示しているのは、前に読み込んだ内容です。'
              : '読み込めませんでした。'}
            サーバーが動いているか、ネットワークにつながっているかを確かめてください。
          </>
        ) : (
          <span className={styles.loading}>読み込み中です…</span>
        )}
      </p>
      {/* やり直している間も残して、フォーカスを失わないようにする */}
      {failed && (
        <button
          type="button"
          className={buttonStyles.outline}
          onClick={() => {
            setIsRetrying(true);
            onRetry();
          }}
        >
          もう一度読み込む
        </button>
      )}
    </div>
  );
}
