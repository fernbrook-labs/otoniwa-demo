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
 */
export function findOccupiedRooms(db: Database, range: TimeRange): RoomId[] {
  return db
    .prepare<TimeRange, RoomId>(
      `SELECT DISTINCT room FROM occupied_slots
       WHERE date = @date AND start_time < @endTime AND @startTime < end_time
       ORDER BY room`,
    )
    .pluck()
    .all(range);
}
