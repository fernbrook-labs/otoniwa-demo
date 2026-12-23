import { type RefObject, useLayoutEffect, useRef } from 'react';

/** 画面の本文の先頭に、フォーカスを移す。パネルを開いている間は、パネルの「閉じる」に移す。 */
export function focusTop(): void {
  const closeButton = document.querySelector<HTMLElement>('dialog[open] > header button');
  (closeButton ?? document.querySelector('main'))?.focus();
}

/** container の中を、先に書いたセレクターから探し、最初に見つかった部品にフォーカスを移す。 */
export function focusOn(container: Element | null, ...selectors: string[]): void {
  for (const selector of selectors) {
    const element = container?.querySelector<HTMLElement>(selector);
    if (element) {
      element.focus();
      return;
    }
  }
}

/** フォーカスを持ったまま消える部品に付ける。続きから操作できるように、先頭に移す。 */
export function useFocusFallback<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    return () => {
      if (element && element === document.activeElement) focusTop();
    };
  }, []);
  return ref;
}
