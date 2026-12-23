import type { Reservation } from '../shared/api.ts';
import type { Database } from './database.ts';

type ReservationRow = Omit<Reservation, 'number'> & { id: number };

const COLUMNS = `id, version, status, room, date, start_time AS startTime, end_time AS endTime,
  group_name AS groupName, people, memo, price, created_at AS createdAt,
  checked_in_at AS checkedInAt, settled_at AS settledAt, payment_method AS paymentMethod,
  cancel_reason AS cancelReason`;

function toReservation({ id, ...row }: ReservationRow): Reservation {
  return { number: formatNumber(id), ...row };
}

/** 予約番号。数字は最低4桁で、9999件を超えると桁が増える。 */
function formatNumber(id: number): string {
  return `R${String(id).padStart(4, '0')}`;
}

/** その日の予約。キャンセルを除き、開始時刻、室名の順に並べる。 */
export function listReservations(db: Database, date: string): Reservation[] {
  return db
    .prepare<[string], ReservationRow>(
      `SELECT ${COLUMNS} FROM reservations
       WHERE date = ? AND status <> 'cancelled'
       ORDER BY start_time, room`,
    )
    .all(date)
    .map(toReservation);
}
