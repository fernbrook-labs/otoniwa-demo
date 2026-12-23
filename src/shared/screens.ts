/** 画面の経路と名前。ナビ、画面の切り替え、サーバーの経路は、すべてこの一覧を使う。 */
export const SCREENS = [
  { path: '/', name: '予約台帳' },
  { path: '/search', name: '予約検索' },
  { path: '/maintenance', name: '整備枠' },
  { path: '/sales', name: '売上' },
] as const;

export type ScreenPath = (typeof SCREENS)[number]['path'];
