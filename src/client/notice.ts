import { useSyncExternalStore } from 'react';
import { openerIdOfPanel, subscribe as subscribeToMoves } from './router.tsx';

/** 操作に成功したことの知らせ。 */
export interface NoticeContent {
  title: string;
  details: string[];
  /** 気をつけてほしいこと */
  warning?: string;
}

const listeners = new Set<() => void>();
let notice: NoticeContent | null = null;
let shownAt = '';

/** 画面の上に知らせを出す。null なら消す。画面や日付を変えるか、パネルを開いたときも消える。 */
export function showNotice(content: NoticeContent | null): void {
  notice = content;
  shownAt = window.location.href;
  for (const listener of listeners) listener();
}

subscribeToMoves(() => {
  if (!notice) return;
  // 残しておくと、次の操作をやめたときに、その操作が済んだように見える
  if (window.location.href !== shownAt || openerIdOfPanel() !== null) showNotice(null);
});

export function useNotice(): NoticeContent | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => notice,
  );
}
