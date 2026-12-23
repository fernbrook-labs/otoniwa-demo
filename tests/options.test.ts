import { expect, test } from 'vitest';
import { readOptions, StartupError } from '../src/server/options.ts';

test('引数がなければ、ポート3000で、すべてのネットワークから受け付け、実時刻を使う', () => {
  expect(readOptions([])).toEqual({ port: 3000, host: '0.0.0.0', now: null });
});

test('ポート、ホスト、日時を指定できる', () => {
  const args = ['--port', '8080', '--host', '127.0.0.1', '--now', '2028-02-29T00:00:00'];
  expect(readOptions(args)).toEqual({
    port: 8080,
    host: '127.0.0.1',
    now: '2028-02-29T00:00:00+09:00',
  });
});

test('同じ引数を2回指定すると、後の値を使う', () => {
  const args = ['--now', '2027-01-16T12:15:00', '--now', '2027-01-16T13:00:00'];
  expect(readOptions(args).now).toBe('2027-01-16T13:00:00+09:00');
});

test.each([
  ['数字ではないポート', ['--port', 'abc']],
  ['負のポート', ['--port=-1']],
  ['大きすぎるポート', ['--port', '70000']],
  ['小数のポート', ['--port', '3000.5']],
  ['空のポート', ['--port', '']],
  ['実在しない日付', ['--now', '2027-02-29T00:00:00']],
  ['24時', ['--now', '2027-01-16T24:00:00']],
  ['60分', ['--now', '2027-01-16T12:60:00']],
  ['秒のない日時', ['--now', '2027-01-16T12:15']],
  ['空の日時', ['--now', '']],
  ['値のない引数', ['--now']],
  ['知らない引数', ['--debug']],
  ['余分な語', ['8080']],
])('%s は拒否する', (_name, args) => {
  expect(() => readOptions(args)).toThrow(StartupError);
});
