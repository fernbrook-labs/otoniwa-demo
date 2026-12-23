import { type ReactNode, type SyntheticEvent, useLayoutEffect, useRef } from 'react';
import { closePanel, openerIdOfPanel } from '../router.tsx';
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
      (opener ?? document.querySelector('main'))?.focus();
    };
  }, []);

  // Esc と、スマートフォンの「戻る」で起きる。閉じるのは、履歴が戻ってからにする
  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    // React は、中に置いたカレンダーの cancel もここへ伝える
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    closePanel();
  };

  // 続けて Esc を押したときなど、ブラウザが止めさせずに閉じた場合にも、履歴を合わせる
  const handleClose = (event: SyntheticEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget && !event.currentTarget.open) closePanel();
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
        <button type="button" className={buttonStyles.outline} onClick={closePanel}>
          閉じる
        </button>
      </header>
      <div className={styles.body}>{children}</div>
    </dialog>
  );
}
