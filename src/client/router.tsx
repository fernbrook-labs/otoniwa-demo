import { type ComponentProps, type MouseEvent, useSyncExternalStore } from 'react';
import type { RoomId } from '../shared/rooms.ts';

/** 予約の詳細から始める操作。 */
export type ReservationAction = 'change' | 'cancel' | 'check-in' | 'settle';

/** 画面の上に開くパネル。 */
export type PanelState =
  | {
      name: 'reservation';
      number: string;
      /** 詳細から始めた操作。なければ、詳細を表示しているところ */
      action?: ReservationAction;
      /** 入力を終えて、確認しているところか */
      isConfirming?: boolean;
    }
  | {
      name: 'new-reservation';
      date: string;
      /** 台帳の空きマスから開いたときの、部屋と開始時刻 */
      room?: RoomId;
      startTime?: string;
      /** 入力を終えて、確認しているところか */
      isConfirming?: boolean;
    }
  | {
      name: 'maintenance';
      id: number;
      /** 解除の確認をしているところか */
      isConfirming?: boolean;
    }
  | {
      name: 'new-maintenance';
      date: string;
      /** 入力を終えて、確認しているところか */
      isConfirming?: boolean;
    };

/** ブラウザの履歴に持つ内容。パネルを開いていなければ null。 */
type HistoryState = {
  panel: PanelState;
  /** パネルを開いたボタンの id */
  openerId: string;
  /** パネルの中の、1つ前の段階。開いた直後は null */
  previous: HistoryState;
} | null;

const STORAGE_KEY = 'otoniwa.lastSearches';

/** 画面の経路ごとの、最後に見ていたURLの引数。 */
type LastSearches = Readonly<Record<string, string>>;

const listeners = new Set<() => void>();
let lastSearches = readLastSearches();
let historyState: HistoryState = null;
/** 履歴を戻している間だけ持つ */
let moving: { to: HistoryState; onArrive: (() => void) | undefined; timer: number } | null = null;
let isLocked = false;
/** 確定操作が済んで、パネルを閉じ終わった時刻（ミリ秒） */
let completedAt = Number.NEGATIVE_INFINITY;

/** 画面の移動やパネルの開閉のたびに呼ぶ関数を登録し、やめるための関数を返す。 */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify(): void {
  for (const listener of listeners) listener();
}

function handleMove(): void {
  historyState = window.history.state;
  rememberSearch();
  notify();
}

/** パネルの段階の数。開いていなければ0、開いた直後は1。 */
function depthOf(state: HistoryState): number {
  return state ? depthOf(state.previous) + 1 : 0;
}

/**
 * 履歴を戻して、パネルの前の段階か、パネルを開く前に移る。
 *
 * 戻り終わるのは少しあとになる。その前に続けて呼ばれても、戻りすぎないようにする。
 */
function moveBack(to: HistoryState, onArrive?: () => void): void {
  if (isLocked || moving) return;
  // 閲覧履歴を消したあとなど、戻る先がなければ、その場で移る
  const timer = window.setTimeout(() => {
    window.history.replaceState(to, '');
    finishMove();
  }, 500);
  moving = { to, onArrive, timer };
  window.history.go(depthOf(to) - depthOf(historyState));
}

function finishMove(): void {
  const finished = moving;
  moving = null;
  window.clearTimeout(finished?.timer);
  handleMove();
  finished?.onArrive?.();
}

function handlePopState(): void {
  const depth = depthOf(window.history.state);
  if (moving) {
    if (depth === depthOf(moving.to)) finishMove();
    return;
  }
  const current = depthOf(historyState);
  // 確認などの段階は、前の段階の入力がないと表示できない。「進む」や再読込では、そこに移らない
  const allowed = isLocked ? current : Math.min(depth, Math.max(current, 1));
  if (depth === allowed) handleMove();
  else window.history.go(allowed - depth);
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
window.addEventListener('popstate', handlePopState);
handlePopState();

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
  // 確定のボタンでEnterを続けて2回押すと、2回目が、フォーカスの戻ったこのボタンに当たる
  if (moving || performance.now() - completedAt < 500) return;
  // Safari は、押したボタンにフォーカスを移さない。閉じたときに、ここへ戻るようにする
  opener.focus({ preventScroll: true });
  pushPanel({ panel, openerId: opener.id, previous: null });
}

/** 開いているパネルを、次の段階に進める。「戻る」で、いまの段階に戻れる。 */
export function advancePanel(panel: PanelState): void {
  if (moving || !historyState) return;
  pushPanel({ panel, openerId: historyState.openerId, previous: historyState });
}

function pushPanel(state: HistoryState): void {
  window.history.pushState(state, '');
  handleMove();
}

/** パネルを1つ前の段階に戻す。開いた直後の段階なら閉じる。 */
export function goBackInPanel(): void {
  if (historyState) moveBack(historyState.previous);
}

/** パネルを閉じる。ブラウザの「戻る」と同じ道を通すので、余分な履歴は残らない。 */
export function closePanel(): void {
  if (historyState) moveBack(null);
}

/** 確定操作が済んだパネルを閉じ、閉じ終わったら onClose を呼ぶ。 */
export function completePanel(onClose: () => void): void {
  moveBack(null, () => {
    completedAt = performance.now();
    onClose();
  });
}

/** パネルを閉じているか、前の段階に戻している途中か。 */
export function isPanelMoving(): boolean {
  return moving !== null;
}

/** パネルを閉じている途中か。 */
export function isPanelClosing(): boolean {
  return moving !== null && moving.to === null;
}

/** 確定操作の結果を待つ間、パネルを閉じたり、段階を変えたりできないようにする。 */
export function lockPanel(locked: boolean): void {
  isLocked = locked;
  notify();
}

export function useIsPanelLocked(): boolean {
  return useSyncExternalStore(subscribe, () => isLocked);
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
