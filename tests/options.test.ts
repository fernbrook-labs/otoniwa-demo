import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { StartupError } from '../src/server/errors.ts';
import { readResetOptions, readServerOptions } from '../src/server/options.ts';

const projectDir = path.resolve(import.meta.dirname, '..');

describe('サーバーの引数', () => {
  test('なければ、ポート3000で、すべてのネットワークから受け付け、実時刻と通常用のDBを使う', () => {
    expect(readServerOptions([])).toEqual({
      port: 3000,
      host: '0.0.0.0',
      db: path.join(projectDir, 'data', 'otoniwa.db'),
      evaluation: false,
      now: null,
    });
  });

  test('すべて指定できる', () => {
    const args = ['--port', '8080', '--host', '127.0.0.1', '--now', '2028-02-29T00:00:00'];
    expect(readServerOptions([...args, '--db', 'some/test.db', '--evaluation'])).toEqual({
      port: 8080,
      host: '127.0.0.1',
      db: path.resolve('some/test.db'),
      evaluation: true,
      now: '2028-02-29T00:00:00+09:00',
    });
  });

  test('同じ引数を2回指定すると、後の値を使う', () => {
    const now = ['--now', '2027-01-16T12:15:00', '--now', '2027-01-16T13:00:00'];
    const options = readServerOptions([...now, '--db', 'a.db', '--db', 'b.db']);
    expect(options.now).toBe('2027-01-16T13:00:00+09:00');
    expect(options.db).toBe(path.resolve('b.db'));
  });

  test.each([
    ['数字ではないポート', ['--port', 'abc']],
    ['負のポート', ['--port=-1']],
    ['大きすぎるポート', ['--port', '70000']],
    ['小数のポート', ['--port', '3000.5']],
    ['空のポート', ['--port', '']],
    ['空のホスト', ['--host', '']],
    ['空のDB', ['--db', '']],
    ['実在しない日付', ['--now', '2027-02-29T00:00:00']],
    ['24時', ['--now', '2027-01-16T24:00:00']],
    ['60分', ['--now', '2027-01-16T12:60:00']],
    ['秒のない日時', ['--now', '2027-01-16T12:15']],
    ['空の日時', ['--now', '']],
    ['値のない引数', ['--now']],
    ['知らない引数', ['--debug']],
    ['余分な語', ['8080']],
  ])('%s は拒否する', (_name, args) => {
    expect(() => readServerOptions(args)).toThrow(StartupError);
  });
});

describe('評価用の初期化の引数', () => {
  test('DBの場所を、実行したフォルダーを基準に読む', () => {
    expect(readResetOptions(['--db', 'data/evaluation.db'])).toEqual({
      db: path.resolve('data/evaluation.db'),
    });
  });

  test.each([
    ['DBの場所がない', []],
    ['DBの場所が空', ['--db', '']],
    ['知らない引数がある', ['--db', 'a.db', '--now', '2027-01-16T12:15:00']],
    ['通常用のDBの場所を指定した', ['--db', path.join(projectDir, 'data', 'otoniwa.db')]],
  ])('%s ときは拒否する', (_name, args) => {
    expect(() => readResetOptions(args)).toThrow(StartupError);
  });
});
