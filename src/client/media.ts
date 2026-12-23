import { useSyncExternalStore } from 'react';

const wide = window.matchMedia('(min-width: 1024px)');

function subscribe(listener: () => void): () => void {
  wide.addEventListener('change', listener);
  return () => wide.removeEventListener('change', listener);
}

/** PC向けの表示にする幅か。CSSの切り替えと同じ条件にする。 */
export function useIsWide(): boolean {
  return useSyncExternalStore(subscribe, () => wide.matches);
}
