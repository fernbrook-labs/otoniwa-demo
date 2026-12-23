import { focusMain } from '../focus.ts';
import { showNotice, useNotice } from '../notice.ts';
import buttonStyles from '../styles/button.module.css';
import styles from './Notice.module.css';

/** 操作に成功したことの知らせ。 */
export function Notice() {
  const notice = useNotice();
  return (
    <div className={notice ? styles.notice : undefined}>
      {/* 要素を残したまま文だけを変え、出たときに読み上げられるようにする */}
      <p role="status">
        {notice && (
          <>
            <strong>{notice.title}</strong>
            {notice.details.map((detail) => (
              <span key={detail}>{detail}</span>
            ))}
            {notice.warning && <span className={styles.warning}>{notice.warning}</span>}
          </>
        )}
      </p>
      {notice && (
        <button
          type="button"
          className={buttonStyles.outline}
          onClick={() => {
            focusMain();
            showNotice(null);
          }}
        >
          閉じる
        </button>
      )}
    </div>
  );
}
