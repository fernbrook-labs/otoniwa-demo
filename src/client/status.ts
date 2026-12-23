import type { ReservationStatus } from '../shared/api.ts';

/** 台帳の枠の状態。整備も、予約の状態と並べて扱う。 */
export type EntryStatus = ReservationStatus | 'maintenance';

export const STATUS_NAMES: Record<EntryStatus, string> = {
  reserved: '予約済',
  in_use: '利用中',
  settled: '精算済',
  cancelled: 'キャンセル',
  maintenance: '整備',
};
