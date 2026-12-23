import { type ComponentProps, type MouseEvent, useSyncExternalStore } from 'react';
import type { RoomId } from '../shared/rooms.ts';

/** 画面の上に開くパネル。 */
export type PanelState =
  | { name: 'reservation'; number: string }
  | {
      name: 'new-reservation';
      date: string;
      /** 台帳の空きマスから開いたときの、部屋と開始時刻 */
      room?: RoomId;
      startTime?: string;
    };

/** ブラウザの履歴に持つ内容。パネルを開いていなければ null。 */
type HistoryState = {
  panel: PanelState;
  /** パネルを開いたボタンの id */
  openerId: string;
} | null;

const STORAGE_KEY = 'otoniwa.lastSearches';

/** 画面の経路ごとの、最後に見ていたURLの引数。 */
type LastSearches = Readonly<Record<string, string>>;

const listeners = new Set<() => void>();
let lastSearches = readLastSearches();
let historyState: HistoryState = window.history.state;
/** パネルを閉じるために履歴を戻している間だけ、戻れなかったときに備えるタイマーを持つ */
let closing: number | undefined;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function handleMove(): void {
  window.clearTimeout(closing);
  closing = undefined;
  historyState = window.history.state;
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

/** 開いているパネル。なければ null。再読込しても、開いたまま残る。 */
export function usePanel(): PanelState | null {
  return useSyncExternalStore(subscribe, () => historyState?.panel ?? null);
}

/** 開いているパネルを開いたボタンの id。 */
export function openerIdOfPanel(): string | null {
  return historyState?.openerId ?? null;
}

/** パネルを開く。ブラウザの「戻る」で閉じられるように、履歴を1つ増やす。 */
export function openPanel(opener: HTMLElement, panel: PanelState): void {
  if (closing !== undefined) return;
  // Safari は、押したボタンにフォーカスを移さない。閉じたときに、ここへ戻るようにする
  opener.focus({ preventScroll: true });
  window.history.pushState({ panel, openerId: opener.id } satisfies HistoryState, '');
  handleMove();
}

/**
 * パネルを閉じる。ブラウザの「戻る」と同じ道を通すので、余分な履歴は残らない。
 *
 * 戻り終わるのは少しあとになる。その前に続けて呼ばれても、戻りすぎないようにする。
 */
export function closePanel(): void {
  if (!historyState || closing !== undefined) return;
  closing = window.setTimeout(() => {
    // 閲覧履歴を消したあとなど、戻る先がなければ、その場で閉じる
    window.history.replaceState(null, '');
    handleMove();
  }, 500);
  window.history.back();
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
