import type {
  PaymentMethod,
  Reservation,
  ReservationDetailResponse,
  ReservationEvent,
  Settlement,
} from '../shared/api.ts';
import type { ReservationInput } from '../shared/booking.ts';
import { contentOf, hasChanges, NO_CHANGES_ERROR, toContent } from '../shared/changes.ts';
import type { RoomId } from '../shared/rooms.ts';
import type { SearchConditions } from '../shared/search.ts';
import type { Database } from './database.ts';
import { ApiError, conflict, reservationNotFound } from './errors.ts';
import { findOccupiedRooms } from './slots.ts';

type ReservationRow = Omit<Reservation, 'number'> & { id: number };
type EventRow = Omit<ReservationEvent, 'changes'> & { changes: string | null };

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
export function parseNumber(number: string): number | null {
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

/** その日に精算した分。利用日ではなく、精算日時の日付で選ぶ。精算日時、予約番号の順に並べる。 */
export function listSettlements(db: Database, date: string): Settlement[] {
  return db
    .prepare<[string], Omit<Settlement, 'number'> & { id: number }>(
      `SELECT id, settled_at AS settledAt, room, payment_method AS paymentMethod, price AS amount
       FROM reservations
       WHERE substr(settled_at, 1, 10) = ?
       ORDER BY settled_at, id`,
    )
    .all(date)
    .map(({ id, ...settlement }) => ({ number: formatNumber(id), ...settlement }));
}

/**
 * 条件に合う予約。キャンセルしたものも含め、利用日、開始時刻、室名、予約番号の順に並べる。
 *
 * 予約番号は、全角と小文字を「R0003」の形にそろえて、全体が一致するものを探す。
 * 団体名は、一部が一致するものを探し、英字の大文字と小文字を区別しない。
 */
export function searchReservations(db: Database, conditions: SearchConditions): Reservation[] {
  const { keyword, from, to, status } = conditions;
  return db
    .prepare<unknown[], ReservationRow>(
      // LIKE は % と _ を特別な文字とみなすので使わない
      `SELECT ${COLUMNS} FROM reservations
       WHERE (@keyword = '' OR id = @id OR instr(lower(group_name), lower(@keyword)) > 0)
         AND (@from = '' OR date >= @from)
         AND (@to = '' OR date <= @to)
         AND (@status = '' OR status = @status)
       ORDER BY date, start_time, room, id`,
    )
    .all({ keyword, id: parseNumber(keyword.normalize('NFKC').toUpperCase()), from, to, status })
    .map(toReservation);
}

/** 予約の内容、操作履歴、入室の前に精算が要る予約。同じ時点のものを読む。 */
export function readReservationDetail(db: Database, number: string): ReservationDetailResponse {
  return db.transaction(() => {
    const row = findRow(db, number);
    const events = db
      .prepare<[number], EventRow>(
        `SELECT id, type, occurred_at AS occurredAt, changes FROM reservation_events
         WHERE reservation_id = ?
         ORDER BY occurred_at, id`,
      )
      .all(row.id)
      .map(({ changes, ...event }) => ({
        ...event,
        ...(changes && { changes: JSON.parse(changes) }),
      }));
    const reservation = toReservation(row);
    const isReserved = reservation.status === 'reserved';
    return { reservation, events, unsettled: isReserved ? findUnsettled(db, row.room) : null };
  })();
}

/** その部屋で利用中のまま、精算が済んでいない予約。前の日も含めて、利用日時の最も早いもの。 */
export function findUnsettled(db: Database, room: RoomId): Reservation | null {
  const row = db
    .prepare<[RoomId], ReservationRow>(
      `SELECT ${COLUMNS} FROM reservations
       WHERE room = ? AND status = 'in_use'
       ORDER BY date, start_time
       LIMIT 1`,
    )
    .get(room);
  return row ? toReservation(row) : null;
}

/** 予約の1件。number は、URLに書かれた文字のまま渡す。 */
export function readReservation(db: Database, number: string): Reservation {
  return toReservation(findRow(db, number));
}

function findRow(db: Database, number: string): ReservationRow {
  const row = db
    .prepare<[number | null], ReservationRow>(`SELECT ${COLUMNS} FROM reservations WHERE id = ?`)
    .get(parseNumber(number));
  if (!row) throw reservationNotFound();
  return row;
}

/** 予約を登録し、作成の履歴を残す。枠がふさがっていれば、競合にする。書き込みの中で呼ぶ。 */
export function createReservation(db: Database, input: ReservationInput, now: string): Reservation {
  const content = toContent(input);
  if (findOccupiedRooms(db, content).includes(content.room)) throw conflict();

  const row = db
    .prepare<unknown[], ReservationRow>(
      `INSERT INTO reservations (status, room, date, start_time, end_time, group_name, people, memo,
         price, created_at)
       VALUES ('reserved', @room, @date, @startTime, @endTime, @groupName, @people, @memo,
         @price, @now)
       RETURNING ${COLUMNS}`,
    )
    .get({ ...content, now });
  if (!row) throw new Error('登録した予約を読めません');
  addEvent(db, row.id, { type: 'created', occurredAt: now });
  return toReservation(row);
}

/**
 * 予約を変更し、変更前と変更後の内容を履歴に残す。新しい枠がふさがっていれば、競合にする。
 *
 * ここから下の更新には、同じ書き込みの中で読んだ予約を渡す。
 */
export function changeReservation(
  db: Database,
  reservation: Reservation,
  input: ReservationInput,
  now: string,
): Reservation {
  const before = contentOf(reservation);
  const after = toContent(input);
  if (!hasChanges(before, after)) throw new ApiError('not_allowed', NO_CHANGES_ERROR);
  const id = parseNumber(reservation.number);
  if (findOccupiedRooms(db, after, id).includes(after.room)) throw conflict();
  const changes = { before, after };
  return save(db, { ...reservation, ...after }, { type: 'changed', occurredAt: now, changes });
}

export function cancelReservation(
  db: Database,
  reservation: Reservation,
  cancelReason: string,
  now: string,
): Reservation {
  const cancelled: Reservation = { ...reservation, status: 'cancelled', cancelReason };
  return save(db, cancelled, { type: 'cancelled', occurredAt: now });
}

export function checkInReservation(
  db: Database,
  reservation: Reservation,
  now: string,
): Reservation {
  const checkedIn: Reservation = { ...reservation, status: 'in_use', checkedInAt: now };
  return save(db, checkedIn, { type: 'checked_in', occurredAt: now });
}

/** 予約を精算する。早く終わっても、料金と時間は変えない。 */
export function settleReservation(
  db: Database,
  reservation: Reservation,
  paymentMethod: PaymentMethod,
  now: string,
): Reservation {
  const settled: Reservation = { ...reservation, status: 'settled', settledAt: now, paymentMethod };
  return save(db, settled, { type: 'settled', occurredAt: now });
}

/** 更新した予約を保存し、版を上げて、履歴を残す。 */
function save(
  db: Database,
  updated: Reservation,
  event: Omit<ReservationEvent, 'id'>,
): Reservation {
  const row = db
    .prepare<unknown[], ReservationRow>(
      `UPDATE reservations
       SET version = version + 1, status = @status, room = @room, date = @date,
         start_time = @startTime, end_time = @endTime, group_name = @groupName, people = @people,
         memo = @memo, price = @price, checked_in_at = @checkedInAt, settled_at = @settledAt,
         payment_method = @paymentMethod, cancel_reason = @cancelReason
       WHERE id = @id
       RETURNING ${COLUMNS}`,
    )
    .get({ ...updated, id: parseNumber(updated.number) });
  if (!row) throw new Error('更新した予約を読めません');
  addEvent(db, row.id, event);
  return toReservation(row);
}

function addEvent(db: Database, id: number, event: Omit<ReservationEvent, 'id'>): void {
  const { type, occurredAt, changes } = event;
  db.prepare(
    `INSERT INTO reservation_events (reservation_id, type, occurred_at, changes)
     VALUES (?, ?, ?, ?)`,
  ).run(id, type, occurredAt, changes ? JSON.stringify(changes) : null);
}
