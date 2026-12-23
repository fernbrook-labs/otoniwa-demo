import type { RoomId } from '../shared/rooms.ts';
import type { Database } from './database.ts';

export interface TimeRange {
  date: string;
  startTime: string;
  endTime: string;
}

/**
 * 指定した時間が、予約か整備でふさがっている室。
 * 前の枠の終わりと次の枠の始まりが同じ時刻なら、重ならない。
 *
 * 予約を変更するときは、その予約の id を excludedId に渡して、いまの枠を除く。
 */
export function findOccupiedRooms(
  db: Database,
  { date, startTime, endTime }: TimeRange,
  excludedId: number | null = null,
): RoomId[] {
  return db
    .prepare<unknown[], RoomId>(
      `SELECT DISTINCT room FROM occupied_slots
       WHERE date = @date AND start_time < @endTime AND @startTime < end_time
         AND NOT (kind = 'reservation' AND id IS @excludedId)
       ORDER BY room`,
    )
    .pluck()
    .all({ date, startTime, endTime, excludedId });
}
