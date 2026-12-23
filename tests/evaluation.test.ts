import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { type Database, openDatabase } from '../src/server/database.ts';
import { resetEvaluationDatabase } from '../src/server/evaluation.ts';
import { dumpTables, insertReservation, makeTemporaryDir, removeDir } from './support/database.ts';

let dir: string;
let file: string;
let db: Database;

beforeEach(() => {
  dir = makeTemporaryDir();
  file = `${dir}/evaluation.db`;
  resetEvaluationDatabase(file);
  db = openDatabase(file, { purpose: 'evaluation', create: false });
});

afterEach(() => {
  db.close();
  removeDir(dir);
});

describe('初期状態は、仕様5章の表と一致する', () => {
  test('予約7件', () => {
    const rows = db.prepare('SELECT * FROM reservations ORDER BY id').raw().all();
    const created = '2027-01-15T12:00:00+09:00';
    const day = '2027-01-16';
    const at = (time: string) => `${day}T${time}:00+09:00`;
    // 番号、版、状態、室、日付、開始、終了、団体名、人数、メモ、料金、追加、入室、精算、支払方法、理由
    expect(rows).toEqual([
      [
        1,
        1,
        'settled',
        'A',
        day,
        '10:00',
        '11:30',
        '水色楽団',
        3,
        '',
        3000,
        created,
        at('10:00'),
        at('11:30'),
        'cash',
        null,
      ],
      [
        2,
        1,
        'in_use',
        'A',
        day,
        '12:00',
        '14:00',
        '月曜クラブ',
        4,
        '',
        4000,
        created,
        at('12:00'),
        null,
        null,
        null,
      ],
      [
        3,
        1,
        'reserved',
        'A',
        day,
        '15:30',
        '17:30',
        '南風トリオ',
        3,
        '',
        4000,
        created,
        null,
        null,
        null,
        null,
      ],
      [
        4,
        1,
        'in_use',
        'B',
        day,
        '11:00',
        '13:00',
        '木漏れ日',
        5,
        '',
        4800,
        created,
        at('11:00'),
        null,
        null,
        null,
      ],
      [
        5,
        1,
        'settled',
        'C',
        day,
        '10:00',
        '12:00',
        '朝凪',
        6,
        '',
        6000,
        created,
        at('10:00'),
        at('12:00'),
        'card',
        null,
      ],
      [
        6,
        1,
        'reserved',
        'C',
        day,
        '13:00',
        '15:00',
        'ソラマメ',
        7,
        '',
        6000,
        created,
        null,
        null,
        null,
        null,
      ],
      [
        7,
        1,
        'reserved',
        'D',
        day,
        '15:00',
        '18:00',
        '灯台バンド',
        9,
        '',
        10800,
        created,
        null,
        null,
        null,
        null,
      ],
    ]);
  });

  test('整備1件', () => {
    expect(db.prepare('SELECT * FROM maintenances').all()).toEqual([
      {
        id: 1,
        version: 1,
        room: 'B',
        date: '2027-01-16',
        start_time: '14:00',
        end_time: '15:30',
        reason: '機材点検',
        created_at: '2027-01-15T12:00:00+09:00',
        released_at: null,
      },
    ]);
  });

  test('操作履歴は、予約の状態と合っている', () => {
    const rows = db
      .prepare(
        'SELECT reservation_id, type, occurred_at, changes FROM reservation_events ORDER BY id',
      )
      .raw()
      .all();
    const created = '2027-01-15T12:00:00+09:00';
    expect(rows).toEqual([
      [1, 'created', created, null],
      [1, 'checked_in', '2027-01-16T10:00:00+09:00', null],
      [1, 'settled', '2027-01-16T11:30:00+09:00', null],
      [2, 'created', created, null],
      [2, 'checked_in', '2027-01-16T12:00:00+09:00', null],
      [3, 'created', created, null],
      [4, 'created', created, null],
      [4, 'checked_in', '2027-01-16T11:00:00+09:00', null],
      [5, 'created', created, null],
      [5, 'checked_in', '2027-01-16T10:00:00+09:00', null],
      [5, 'settled', '2027-01-16T12:00:00+09:00', null],
      [6, 'created', created, null],
      [7, 'created', created, null],
    ]);
  });
});

/** 予約、整備、履歴、確定操作の記録のすべてを、初期状態から変える。 */
function changeEverything(): void {
  insertReservation(db, { groupName: '夜風' });
  db.exec(`
    UPDATE reservations SET status = 'cancelled', cancel_reason = '体調不良', version = 2 WHERE id = 3;
    INSERT INTO reservation_events (reservation_id, type, occurred_at)
      VALUES (3, 'cancelled', '2027-01-16T12:15:00+09:00');
    UPDATE maintenances SET released_at = '2027-01-16T12:15:00+09:00', version = 2;
    INSERT INTO operations (key, request, status, response, created_at)
      VALUES ('key-1', '{}', 200, '{}', '2027-01-16T12:15:00+09:00');
  `);
}

describe('もう一度初期化する', () => {
  test('変えた内容がすべて元に戻り、次の予約番号はR0008になる', () => {
    const initial = dumpTables(db);
    changeEverything();
    expect(dumpTables(db)).not.toEqual(initial);

    resetEvaluationDatabase(file);
    expect(dumpTables(db)).toEqual(initial);
    expect(insertReservation(db)).toBe(8);
  });

  test('途中で失敗したら、前の内容をすべて残す', () => {
    changeEverything();
    db.exec(`
      CREATE TRIGGER broken BEFORE INSERT ON maintenances
      BEGIN SELECT raise(ABORT, '途中で失敗'); END
    `);
    const before = dumpTables(db);
    expect(() => resetEvaluationDatabase(file)).toThrow('途中で失敗');
    expect(dumpTables(db)).toEqual(before);
  });
});
