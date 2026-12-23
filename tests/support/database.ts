import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type Database, openDatabase } from '../../src/server/database.ts';
import type { Maintenance, Reservation, ReservationEvent } from '../../src/shared/api.ts';

/** 試験のあいだだけ使うフォルダー。 */
export function makeTemporaryDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'otoniwa-'));
}

/** 中のファイルごと消す。Windows は、閉じた直後のファイルをまだ使用中とみなすことがある。 */
export function removeDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}

export interface TestDatabase {
  file: string;
  db: Database;
  remove(): void;
}

/** この試験だけが使う、空の通常用のDB。 */
export function createTestDatabase(): TestDatabase {
  const dir = makeTemporaryDir();
  const file = path.join(dir, 'test.db');
  const db = openDatabase(file, { purpose: 'normal', create: true });
  return {
    file,
    db,
    remove() {
      db.close();
      removeDir(dir);
    },
  };
}

/** 予約をSQLで直接入れて、idを返す。省いた項目には、状態に合う値を入れる。 */
export function insertReservation(
  db: Database,
  values: Partial<Omit<Reservation, 'number'>> & { id?: number } = {},
): number {
  const status = values.status ?? 'reserved';
  const isSettled = status === 'settled';
  const isCheckedIn = isSettled || status === 'in_use';
  const row = {
    id: null,
    status,
    room: 'A',
    date: '2027-01-16',
    startTime: '10:00',
    endTime: '11:00',
    groupName: '試験バンド',
    people: 1,
    memo: '',
    price: 2000,
    createdAt: '2027-01-15T12:00:00+09:00',
    checkedInAt: isCheckedIn ? '2027-01-16T10:00:00+09:00' : null,
    settledAt: isSettled ? '2027-01-16T11:00:00+09:00' : null,
    paymentMethod: isSettled ? 'cash' : null,
    cancelReason: status === 'cancelled' ? '試験' : null,
    ...values,
  };
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO reservations (id, status, room, date, start_time, end_time, group_name, people,
         memo, price, created_at, checked_in_at, settled_at, payment_method, cancel_reason)
       VALUES (@id, @status, @room, @date, @startTime, @endTime, @groupName, @people,
         @memo, @price, @createdAt, @checkedInAt, @settledAt, @paymentMethod, @cancelReason)`,
    )
    .run(row);
  return Number(lastInsertRowid);
}

/** 予約の操作履歴をSQLで直接入れる。 */
export function insertEvent(
  db: Database,
  reservationId: number,
  event: Omit<ReservationEvent, 'id'>,
): void {
  const { type, occurredAt, changes } = event;
  db.prepare(
    'INSERT INTO reservation_events (reservation_id, type, occurred_at, changes) VALUES (?, ?, ?, ?)',
  ).run(reservationId, type, occurredAt, changes ? JSON.stringify(changes) : null);
}

/** 整備をSQLで直接入れて、idを返す。 */
export function insertMaintenance(
  db: Database,
  values: Partial<Maintenance> & { releasedAt?: string } = {},
): number {
  const row = {
    room: 'A',
    date: '2027-01-16',
    startTime: '10:00',
    endTime: '11:00',
    reason: '試験',
    createdAt: '2027-01-15T12:00:00+09:00',
    releasedAt: null,
    ...values,
  };
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO maintenances (room, date, start_time, end_time, reason, created_at, released_at)
       VALUES (@room, @date, @startTime, @endTime, @reason, @createdAt, @releasedAt)`,
    )
    .run(row);
  return Number(lastInsertRowid);
}

/** すべての表の中身。変わっていないことを確かめるために使う。 */
export function dumpTables(db: Database): Record<string, unknown[]> {
  const names = db
    .prepare<[], string>("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name")
    .pluck()
    .all();
  return Object.fromEntries(names.map((name) => [name, db.prepare(`SELECT * FROM ${name}`).all()]));
}
