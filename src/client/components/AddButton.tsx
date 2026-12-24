import type { ReactNode } from 'react';
import { useFocusFallback } from '../focus.ts';
import { openPanel, type PanelState } from '../router.tsx';
import styles from './AddButton.module.css';

interface AddButtonProps {
  id: string;
  /** 押したときに開くパネル。引き継ぐ日付が決まるまでは null */
  panel: PanelState | null;
  /** 「予約を追加」などの文言 */
  children: ReactNode;
}

/** 予約や整備の追加を始めるボタン。 */
export function AddButton({ id, panel, children }: AddButtonProps) {
  // 予約がない日の画面のボタンは、予約を登録するとなくなる
  const ref = useFocusFallback<HTMLButtonElement>();
  return (
    <button
      ref={ref}
      type="button"
      id={id}
      className={styles.button}
      aria-haspopup="dialog"
      disabled={panel === null}
      onClick={(event) => {
        if (panel) openPanel(event.currentTarget, panel);
      }}
    >
      <span aria-hidden="true">＋</span>
      {children}
    </button>
  );
}
