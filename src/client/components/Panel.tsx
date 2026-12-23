import { type ReactNode, type SyntheticEvent, useLayoutEffect, useRef } from 'react';
import { refresh } from '../api.ts';
import { focusTop } from '../focus.ts';
import {
  closePanel,
  goBackInPanel,
  isPanelClosing,
  openerIdOfPanel,
  useIsPanelLocked,
} from '../router.tsx';
import buttonStyles from '../styles/button.module.css';
import styles from './Panel.module.css';

const TITLE_ID = 'panel-title';

interface PanelProps {
  title: string;
  children: ReactNode;
}

/**
 * 画面の上に重ねるパネル。描くと開き、外すと閉じる。
 *
 * 後ろの画面を操作させないことと、フォーカスを中に移すことは、<dialog> に任せる。
 */
export function Panel({ title, children }: PanelProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const isLocked = useIsPanelLocked();

  // 後始末は、部品がDOMから外れる前に動かす。useEffect では遅く、フォーカスが戻らない
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const openerId = openerIdOfPanel();
    dialog.showModal();
    return () => {
      // カレンダーが開いたままだと、その外にはフォーカスを移せない
      for (const inner of dialog.querySelectorAll('dialog')) inner.close();
      dialog.close();
      // 再読込や画面の回転でボタンが作り直されると、ブラウザは元の場所に戻せない。
      // キャンセルなどでボタンがなくなっていれば、画面の先頭に戻す
      const opener = openerId ? document.getElementById(openerId) : null;
      if (opener) opener.focus();
      else focusTop();
      // 開いている間に、自分かほかの端末の操作で変わったかもしれない
      refresh();
    };
  }, []);

  // Esc と、スマートフォンの「戻る」で起きる。表示を変えるのは、履歴が戻ってからにする
  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    // React は、中に置いたカレンダーの cancel もここへ伝える。止められなければ、続けて起きる
    // close で扱う
    if (event.target !== event.currentTarget || !event.cancelable) return;
    event.preventDefault();
    goBackInPanel();
  };

  // 続けて Esc を押すと、ブラウザは止めさせずに閉じる。戻るのは1段階だけなので、開き直す
  const handleClose = (event: SyntheticEvent<HTMLDialogElement>) => {
    const dialog = event.currentTarget;
    if (event.target !== dialog || dialog.open) return;
    goBackInPanel();
    if (!isPanelClosing()) dialog.showModal();
  };

  return (
    <dialog
      ref={ref}
      className={styles.panel}
      aria-labelledby={TITLE_ID}
      onCancel={handleCancel}
      onClose={handleClose}
    >
      <header className={styles.header}>
        <h2 id={TITLE_ID}>{title}</h2>
        <button
          type="button"
          className={buttonStyles.outline}
          disabled={isLocked}
          onClick={() => closePanel()}
        >
          閉じる
        </button>
      </header>
      <div className={styles.body}>{children}</div>
    </dialog>
  );
}
