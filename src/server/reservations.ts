import type { Reservation, ReservationDetailResponse, ReservationEvent } from '../shared/api.ts';
import type { ReservationInput } from '../shared/booking.ts';
import { contentOf, hasChanges, NO_CHANGES_ERROR, toContent } from '../shared/changes.ts';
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

/** 予約の内容と操作履歴。同じ時点のものを読む。 */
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
    return { reservation: toReservation(row), events };
  })();
}

/** 更新する予約を読む。画面が見ていた版と違えば、競合にする。書き込みの中で呼ぶ。 */
export function readForUpdate(db: Database, number: string, expectedVersion: number): Reservation {
  const row = findRow(db, number);
  if (row.version !== expectedVersion) throw conflict();
  return toReservation(row);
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
 * 予約を変更し、変更前と変更後の内容を履歴に残す。
 *
 * 新しい枠がふさがっていれば、競合にする。readForUpdate で読んだ予約を、同じ書き込みの中で渡す。
 */
export function changeReservation(
  db: Database,
  reservation: Reservation,
  input: ReservationInput,
  now: string,
): Reservation {
  const id = parseNumber(reservation.number);
  const before = contentOf(reservation);
  const after = toContent(input);
  if (!hasChanges(before, after)) throw new ApiError('not_allowed', NO_CHANGES_ERROR);
  if (findOccupiedRooms(db, after, id).includes(after.room)) throw conflict();

  const row = db
    .prepare<unknown[], ReservationRow>(
      `UPDATE reservations
       SET version = version + 1, room = @room, date = @date, start_time = @startTime,
         end_time = @endTime, group_name = @groupName, people = @people, memo = @memo,
         price = @price
       WHERE id = @id
       RETURNING ${COLUMNS}`,
    )
    .get({ ...after, id });
  if (!row) throw new Error('変更した予約を読めません');
  addEvent(db, row.id, { type: 'changed', occurredAt: now, changes: { before, after } });
  return toReservation(row);
}

/** 予約をキャンセルし、履歴を残す。readForUpdate で読んだ予約を、同じ書き込みの中で渡す。 */
export function cancelReservation(
  db: Database,
  reservation: Reservation,
  reason: string,
  now: string,
): Reservation {
  const row = db
    .prepare<unknown[], ReservationRow>(
      `UPDATE reservations
       SET version = version + 1, status = 'cancelled', cancel_reason = @reason
       WHERE id = @id
       RETURNING ${COLUMNS}`,
    )
    .get({ reason, id: parseNumber(reservation.number) });
  if (!row) throw new Error('キャンセルした予約を読めません');
  addEvent(db, row.id, { type: 'cancelled', occurredAt: now });
  return toReservation(row);
}

function addEvent(db: Database, id: number, event: Omit<ReservationEvent, 'id'>): void {
  const { type, occurredAt, changes } = event;
  db.prepare(
    `INSERT INTO reservation_events (reservation_id, type, occurred_at, changes)
     VALUES (?, ?, ?, ?)`,
  ).run(id, type, occurredAt, changes ? JSON.stringify(changes) : null);
}
