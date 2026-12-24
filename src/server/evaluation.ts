import type { PaymentMethod, ReservationStatus } from '../shared/api.ts';
import { minutesBetween } from '../shared/datetime.ts';
import { priceOf, type RoomId } from '../shared/rooms.ts';
import { type Database, openDatabase, write } from './database.ts';

const DATE = '2027-01-16';
const CREATED_AT = '2027-01-15T12:00:00+09:00';

type Seed = [
  room: RoomId,
  startTime: string,
  endTime: string,
  groupName: string,
  people: number,
  status: ReservationStatus,
  paymentMethod?: PaymentMethod,
];

/** 仕様5章の予約。R0001から順に並べる。 */
const RESERVATIONS: Seed[] = [
  ['A', '10:00', '11:30', '水色楽団', 3, 'settled', 'cash'],
  ['A', '12:00', '14:00', '月曜クラブ', 4, 'in_use'],
  ['A', '15:30', '17:30', '南風トリオ', 3, 'reserved'],
  ['B', '11:00', '13:00', '木漏れ日', 5, 'in_use'],
  ['C', '10:00', '12:00', '朝凪', 6, 'settled', 'card'],
  ['C', '13:00', '15:00', 'ソラマメ', 7, 'reserved'],
  ['D', '15:00', '18:00', '灯台バンド', 9, 'reserved'],
];

/**
 * 評価用のDBを初期状態にする。なければ作り、通常用のDBなら拒否する。
 *
 * ファイルは置き換えずに中身だけを入れ替えるので、サーバーを動かしたままでも使える。
 */
export function resetEvaluationDatabase(file: string): void {
  const db = openDatabase(file, { purpose: 'evaluation', create: true });
  try {
    write(db, () => {
      // sqlite_sequence も空にして、番号を1から振り直す
      db.exec(`
        DELETE FROM operations;
        DELETE FROM reservation_events;
        DELETE FROM reservations;
        DELETE FROM maintenances;
        DELETE FROM sqlite_sequence;
      `);
      for (const seed of RESERVATIONS) addReservation(db, seed);
      db.prepare(
        `INSERT INTO maintenances (room, date, start_time, end_time, reason, created_at)
         VALUES ('B', ?, '14:00', '15:30', '機材点検', ?)`,
      ).run(DATE, CREATED_AT);
    });
  } finally {
    db.close();
  }
}

/** 予約を、状態に合った履歴と一緒に入れる。入室は開始時刻、精算は終了時刻とする。 */
function addReservation(db: Database, seed: Seed): void {
  const [room, startTime, endTime, groupName, people, status, paymentMethod = null] = seed;
  const checkedInAt = status === 'reserved' ? null : `${DATE}T${startTime}:00+09:00`;
  const settledAt = status === 'settled' ? `${DATE}T${endTime}:00+09:00` : null;

  const { lastInsertRowid: id } = db
    .prepare(
      `INSERT INTO reservations (room, date, start_time, end_time, group_name, people, memo,
         price, status, created_at, checked_in_at, settled_at, payment_method)
       VALUES (@room, @date, @startTime, @endTime, @groupName, @people, '',
         @price, @status, @createdAt, @checkedInAt, @settledAt, @paymentMethod)`,
    )
    .run({
      room,
      date: DATE,
      startTime,
      endTime,
      groupName,
      people,
      price: priceOf(room, minutesBetween(startTime, endTime)),
      status,
      createdAt: CREATED_AT,
      checkedInAt,
      settledAt,
      paymentMethod,
    });

  const addEvent = db.prepare(
    'INSERT INTO reservation_events (reservation_id, type, occurred_at) VALUES (?, ?, ?)',
  );
  addEvent.run(id, 'created', CREATED_AT);
  if (checkedInAt) addEvent.run(id, 'checked_in', checkedInAt);
  if (settledAt) addEvent.run(id, 'settled', settledAt);
}
