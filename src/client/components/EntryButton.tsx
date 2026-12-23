import type { ReactNode } from 'react';
import type { Entry } from '../entries.ts';
import { useFocusFallback } from '../focus.ts';
import { openPanel } from '../router.tsx';
import { STATUS_NAMES } from '../status.ts';

interface EntryButtonProps {
  entry: Entry;
  className: string | undefined;
  children: ReactNode;
}

/** 台帳の1件。押すと、予約か整備の詳細を開く。 */
export function EntryButton({ entry, className, children }: EntryButtonProps) {
  const { key, room, startTime, endTime, name, status, panel } = entry;
  // 変更した予約は、別の部屋や日付に移る
  const ref = useFocusFallback<HTMLButtonElement>();
  return (
    <button
      ref={ref}
      type="button"
      id={key}
      className={className}
      aria-haspopup="dialog"
      // 短い枠では省く名称と、枠の位置で示している室も、読み上げでは伝える
      aria-label={`${startTime} – ${endTime} ${room}室 ${name} ${STATUS_NAMES[status]}`}
      onClick={(event) => openPanel(event.currentTarget, panel)}
    >
      {children}
    </button>
  );
}
