import type { ReactNode } from 'react';
import { useFocusFallback } from '../focus.ts';
import { advancePanel, type PanelState } from '../router.tsx';
import buttonStyles from '../styles/button.module.css';

interface AdvanceButtonProps {
  id?: string;
  /** 次にすることとして、目立たせるか */
  isPrimary?: boolean | undefined;
  /** 押したときに進む段階 */
  to: PanelState;
  children: ReactNode;
}

/** パネルの中の、次の段階に進むボタン。 */
export function AdvanceButton({ id, isPrimary, to, children }: AdvanceButtonProps) {
  // 開いている間に、時刻やほかの端末の操作で、できなくなることがある
  const ref = useFocusFallback<HTMLButtonElement>();
  return (
    <button
      ref={ref}
      type="button"
      id={id}
      className={isPrimary ? buttonStyles.primary : buttonStyles.outline}
      onClick={() => advancePanel(to)}
    >
      {children}
    </button>
  );
}
