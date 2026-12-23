import { type ComponentProps, type MouseEvent, useSyncExternalStore } from 'react';

const STORAGE_KEY = 'otoniwa.lastSearches';

/** 画面の経路ごとの、最後に見ていたURLの引数。 */
type LastSearches = Readonly<Record<string, string>>;

const listeners = new Set<() => void>();
let lastSearches = readLastSearches();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function handleMove(): void {
  rememberSearch();
  for (const listener of listeners) listener();
}

function rememberSearch(): void {
  const { pathname, search } = window.location;
  lastSearches = { ...lastSearches, [pathname]: search };
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(lastSearches));
  } catch {
    // ブラウザの設定で使えなければ、再読込までの間だけ覚える
  }
}

function readLastSearches(): LastSearches {
  try {
    return JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? '{}');
  } catch {
    return {};
  }
}

rememberSearch();
window.addEventListener('popstate', handleMove);

/** いま開いている経路。 */
export function usePathname(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname);
}

/** いま開いているURLの引数。「?date=2027-01-20」の形で、なければ空文字。 */
export function useSearch(): string {
  return useSyncExternalStore(subscribe, () => window.location.search);
}

/** 画面の経路ごとの、最後に見ていた引数。ナビで戻ったときに引き継ぐ。 */
export function useLastSearches(): LastSearches {
  return useSyncExternalStore(subscribe, () => lastSearches);
}

/**
 * ページを読み込み直さずに移る。いまと同じ場所なら何もしない。
 *
 * replace を付けると、履歴を増やさずに、いまのURLを置き換える。
 */
export function navigate(to: string, { replace = false } = {}): void {
  if (to === window.location.pathname + window.location.search) return;
  if (replace) window.history.replaceState(null, '', to);
  else window.history.pushState(null, '', to);
  handleMove();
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
