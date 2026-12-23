import type { AvailableRoom } from '../shared/api.ts';
import type { BookingConditions } from '../shared/booking.ts';
import { addMinutes } from '../shared/datetime.ts';
import { priceOf, ROOMS } from '../shared/rooms.ts';
import type { Database } from './database.ts';
import { findOccupiedRooms } from './slots.ts';

/**
 * 条件に合う空室と総額。料金の安い順で、同じ料金なら室名の順。
 *
 * excludedId の予約の枠は、空いているとみなす。
 */
export function findAvailableRooms(
  db: Database,
  conditions: BookingConditions,
  excludedId: number | null = null,
): AvailableRoom[] {
  const { date, startTime, durationMinutes, people } = conditions;
  const endTime = addMinutes(startTime, durationMinutes);
  const occupied = findOccupiedRooms(db, { date, startTime, endTime }, excludedId);
  return (
    ROOMS.filter(({ id, capacity }) => people <= capacity && !occupied.includes(id))
      .map(({ id }) => ({ room: id, price: priceOf(id, durationMinutes) }))
      // ROOMS は室名の順なので、同じ料金なら室名の順のまま残る
      .sort((a, b) => a.price - b.price)
  );
}
