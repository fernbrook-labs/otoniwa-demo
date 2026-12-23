import { type RefObject, useLayoutEffect, useRef } from 'react';

/** 画面の本文の先頭に、フォーカスを移す。 */
export function focusMain(): void {
  document.querySelector('main')?.focus();
}

/** フォーカスを持ったまま消える部品に付ける。続きから操作できるように、本文の先頭に移す。 */
export function useFocusFallback<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    return () => {
      if (element && element === document.activeElement) focusMain();
    };
  }, []);
  return ref;
}
