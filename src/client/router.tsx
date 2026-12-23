import { type ComponentProps, type MouseEvent, useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

window.addEventListener('popstate', notify);

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** いま開いている経路。 */
export function usePathname(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname);
}

/** ページを読み込み直さずに移る。いまと同じ場所なら、履歴を増やさない。 */
export function navigate(to: string): void {
  if (to === window.location.pathname + window.location.search) return;
  window.history.pushState(null, '', to);
  notify();
}

type LinkProps = Omit<ComponentProps<'a'>, 'href' | 'onClick'> & { to: string };

export function Link({ to, ...props }: LinkProps) {
  const handleClick = (event: MouseEvent) => {
    // 新しいタブで開く操作などは、ブラウザに任せる
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    navigate(to);
  };
  return <a {...props} href={to} onClick={handleClick} />;
}
