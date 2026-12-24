import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import SQLite from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { migrate, openDatabase, write } from '../src/server/database.ts';
import { StartupError } from '../src/server/errors.ts';
import { SCHEMA_VERSIONS } from '../src/server/schema.ts';
import { dumpTables, insertReservation, makeTemporaryDir, removeDir } from './support/database.ts';

const NORMAL = { purpose: 'normal', create: true } as const;
const EVALUATION = { purpose: 'evaluation', create: true } as const;

let dir: string;
let file: string;

beforeEach(() => {
  dir = makeTemporaryDir();
  file = path.join(dir, 'data', 'test.db');
});

afterEach(() => {
  removeDir(dir);
});

function createDatabase(setUp: (db: SQLite.Database) => void): void {
  const db = openDatabase(file, NORMAL);
  setUp(db);
  db.close();
}

describe('DBを開く', () => {
  test('ないフォルダーごと、空の状態で作る', () => {
    const db = openDatabase(file, NORMAL);
    expect(dumpTables(db)).toMatchObject({
      database_info: [{ purpose: 'normal' }],
      reservations: [],
      maintenances: [],
      reservation_events: [],
      operations: [],
    });
    db.close();
  });

  test('開き直しても、内容が残る', () => {
    createDatabase((db) => insertReservation(db, { groupName: '夜風' }));
    const db = openDatabase(file, NORMAL);
    expect(dumpTables(db).reservations).toMatchObject([{ id: 1, group_name: '夜風' }]);
    db.close();
  });

  test('評価用のDBは、通常の起動でも開ける', () => {
    openDatabase(file, EVALUATION).close();
    openDatabase(file, NORMAL).close();
  });

  test('作らない指定でファイルがなければ、何も作らずに準備の方法を案内する', () => {
    const open = () => openDatabase(file, { purpose: 'evaluation', create: false });
    expect(open).toThrow(StartupError);
    expect(open).toThrow('npm run eval:reset');
    expect(existsSync(path.dirname(file))).toBe(false);
  });
});

describe('使えないファイルは、中身を変えずに拒否する', () => {
  function expectRejected(reason: string, options: Parameters<typeof openDatabase>[1]): void {
    const before = readFileSync(file);
    const open = () => openDatabase(file, options);
    expect(open).toThrow(StartupError);
    expect(open).toThrow(reason);
    expect(readFileSync(file).equals(before)).toBe(true);
  }

  test('DBではないファイル', () => {
    file = path.join(dir, 'memo.txt');
    writeFileSync(file, 'これは予約データではありません。\n'.repeat(100));
    expectRejected('SQLITE_NOTADB', NORMAL);
  });

  test('別のアプリのDB', () => {
    file = path.join(dir, 'other.db');
    const other = new SQLite(file);
    other.exec('CREATE TABLE notes (body TEXT)');
    other.close();
    expectRejected('音庭の予約データではありません', NORMAL);
  });

  test('新しい版のアプリで作られたDB', () => {
    createDatabase((db) => db.pragma(`user_version = ${SCHEMA_VERSIONS.length + 1}`));
    expectRejected('新しい版のアプリ', NORMAL);
  });

  test('評価用を求めたときの、通常用のDB', () => {
    createDatabase((db) => insertReservation(db));
    expectRejected('通常用の予約データ', EVALUATION);
  });
});

describe('構造の版を上げる', () => {
  const added = 'ALTER TABLE reservations ADD COLUMN color TEXT';

  test('データを保ったまま、足りない版だけを当てる', () => {
    createDatabase((db) => {
      insertReservation(db, { groupName: '夜風' });
      migrate(db, [...SCHEMA_VERSIONS, added]);
      migrate(db, [...SCHEMA_VERSIONS, added]);
      expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSIONS.length + 1);
      expect(dumpTables(db).reservations).toMatchObject([{ group_name: '夜風', color: null }]);
    });
  });

  test('途中で失敗したら、版も内容も元のままにする', () => {
    createDatabase((db) => {
      insertReservation(db);
      const before = dumpTables(db);
      expect(() => migrate(db, [...SCHEMA_VERSIONS, added, 'DROP TABLE missing'])).toThrow();
      expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSIONS.length);
      expect(dumpTables(db)).toEqual(before);
    });
  });
});

describe('書き込みのトランザクション', () => {
  test('途中で例外が起きたら、すべて取り消す。番号も進まない', () => {
    createDatabase((db) => {
      const fail = () =>
        write(db, () => {
          insertReservation(db);
          throw new Error('途中で失敗');
        });
      expect(fail).toThrow('途中で失敗');
      expect(dumpTables(db).reservations).toEqual([]);
      expect(insertReservation(db)).toBe(1);
    });
  });

  test('ほかの接続が書き込んでいる間は、処理を始めない', () => {
    createDatabase((db) => {
      const other = openDatabase(file, NORMAL);
      other.pragma('busy_timeout = 0');
      let started = false;
      write(db, () => {
        const attempt = () =>
          write(other, () => {
            started = true;
          });
        expect(attempt).toThrow('database is locked');
      });
      expect(started).toBe(false);
      other.close();
    });
  });
});

describe('状態と合わない予約は保存できない', () => {
  test.each([
    ['入室日時のない利用中', { status: 'in_use', checkedInAt: null }],
    ['支払方法のない精算済', { status: 'settled', paymentMethod: null }],
    ['精算日時のある予約済', { status: 'reserved', settledAt: '2027-01-16T11:00:00+09:00' }],
    ['理由のないキャンセル', { status: 'cancelled', cancelReason: null }],
    ['終了が開始より前', { startTime: '11:00', endTime: '10:00' }],
    ['小数の人数', { people: 1.5 }],
  ] as const)('%s', (_name, values) => {
    createDatabase((db) => {
      expect(() => insertReservation(db, values)).toThrow(/constraint|cannot store/i);
    });
  });
});
