import type { Reservation, ReservationDetailResponse, ReservationEvent } from '../shared/api.ts';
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

/** 予約番号の id。「R1」や「R00001」のように、番号の形でなければ null。 */
function parseNumber(number: string): number | null {
  return /^R(\d{4}|[1-9]\d{4,})$/.test(number) ? Number(number.slice(1)) : null;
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

/** 予約の内容と操作履歴。同じ時点のものを読む。その番号の予約がなければ null。 */
export function readReservationDetail(
  db: Database,
  number: string,
): ReservationDetailResponse | null {
  return db.transaction(() => {
    const row = db
      .prepare<[number | null], ReservationRow>(`SELECT ${COLUMNS} FROM reservations WHERE id = ?`)
      .get(parseNumber(number));
    if (!row) return null;
    const events = db
      .prepare<[number], ReservationEvent>(
        `SELECT id, type, occurred_at AS occurredAt FROM reservation_events
         WHERE reservation_id = ?
         ORDER BY occurred_at, id`,
      )
      .all(row.id);
    return { reservation: toReservation(row), events };
  })();
}
