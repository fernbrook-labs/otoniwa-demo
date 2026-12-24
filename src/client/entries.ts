import type { LedgerResponse } from '../shared/api.ts';
import type { RoomId } from '../shared/rooms.ts';
import type { PanelState } from './router.tsx';
import type { EntryStatus } from './status.ts';

/** 台帳に並べる1件。予約と整備を同じ形にしたもの。 */
export interface Entry {
  /** 予約番号。整備は「M1」の形 */
  key: string;
  room: RoomId;
  startTime: string;
  endTime: string;
  /** 団体名、または整備の理由 */
  name: string;
  status: EntryStatus;
  /** 押したときに開く、詳細のパネル */
  panel: PanelState;
}

type EntrySource = Pick<LedgerResponse, 'reservations' | 'maintenances'>;

/** 予約と整備を1つにまとめ、開始時刻、室名の順に並べる。 */
export function toEntries({ reservations, maintenances }: EntrySource): Entry[] {
  const entries: Entry[] = [
    ...reservations.map((reservation) => ({
      ...pickSlot(reservation),
      key: reservation.number,
      name: reservation.groupName,
      status: reservation.status,
      panel: { name: 'reservation' as const, number: reservation.number },
    })),
    ...maintenances.map((maintenance) => ({
      ...pickSlot(maintenance),
      key: `M${maintenance.id}`,
      name: maintenance.reason,
      status: 'maintenance' as const,
      panel: { name: 'maintenance' as const, id: maintenance.id },
    })),
  ];
  const order = ({ startTime, room }: Entry) => startTime + room;
  return entries.sort((a, b) => (order(a) < order(b) ? -1 : 1));
}

function pickSlot({ room, startTime, endTime }: Pick<Entry, 'room' | 'startTime' | 'endTime'>) {
  return { room, startTime, endTime };
}
