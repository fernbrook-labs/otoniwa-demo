import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createApp } from '../src/server/app.ts';
import { fixedClock, systemClock } from '../src/server/clock.ts';
import {
  createTestDatabase,
  makeTemporaryDir,
  removeDir,
  type TestDatabase,
} from './support/database.ts';

let clientDir: string;
let database: TestDatabase;
let app: FastifyInstance;

beforeEach(() => {
  clientDir = makeTemporaryDir();
  writeFileSync(path.join(clientDir, 'index.html'), '<title>画面</title>');
  mkdirSync(path.join(clientDir, 'assets'));
  writeFileSync(path.join(clientDir, 'assets', 'main.js'), 'export {};');
  database = createTestDatabase();
  app = createApp({
    clock: fixedClock('2027-01-16T12:15:00+09:00'),
    db: database.db,
    clientDir,
  });
});

afterEach(async () => {
  await app.close();
  database.remove();
  removeDir(clientDir);
});

describe('現在日時のAPI', () => {
  test('固定した日時を返し、保存させない', async () => {
    const response = await app.inject('/api/clock');
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({ now: '2027-01-16T12:15:00+09:00', fixed: true });
  });

  test('固定していなければ、実時刻を日本時間で返す', async () => {
    const real = createApp({ clock: systemClock, db: database.db, clientDir });
    const before = Math.floor(Date.now() / 1000) * 1000;
    const { now, fixed } = (await real.inject('/api/clock')).json();
    expect(fixed).toBe(false);
    expect(now).toMatch(/\+09:00$/);
    expect(Date.parse(now)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(now)).toBeLessThanOrEqual(Date.now());
    await real.close();
  });
});

describe('画面', () => {
  test.each(['/', '/search', '/maintenance', '/sales', '/sales?date=2027-01-16'])(
    '%s を開くと、画面のHTMLを返す',
    async (url) => {
      const response = await app.inject(url);
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
      expect(response.body).toContain('画面');
    },
  );

  test('HTMLは、使う前に毎回サーバーに確かめさせる', async () => {
    const response = await app.inject('/');
    expect(response.headers['cache-control']).toContain('max-age=0');
    expect(response.headers.etag).toBeTruthy();
  });

  test('ビルドしたファイルを返す', async () => {
    const response = await app.inject('/assets/main.js');
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('javascript');
  });
});

describe('存在しない経路', () => {
  test.each([
    ['GET', '/api'],
    ['GET', '/api/unknown'],
    ['GET', '/api/unknown?x=1'],
    ['GET', '/api//unknown'],
    ['POST', '/api/unknown'],
    ['POST', '/api/clock'],
  ] as const)('%s %s は、404のJSONを返す', async (method, url) => {
    const response = await app.inject({ method, url });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ code: 'not_found', message: '見つかりません' });
  });

  test.each(['/unknown', '/assets/missing.js', '/apiary'])(
    '%s は、画面のHTMLではなく404を返す',
    async (url) => {
      const response = await app.inject(url);
      expect(response.statusCode).toBe(404);
      expect(response.headers['content-type']).toContain('text/plain');
    },
  );
});

test('本文がJSONとして壊れていたら、要求の誤りとして拒否する', async () => {
  const response = await app.inject({
    method: 'POST',
    url: '/api/unknown',
    headers: { 'content-type': 'application/json' },
    payload: '{ "broken": ',
  });
  expect(response.statusCode).toBe(400);
  expect(response.json()).toEqual({
    code: 'bad_request',
    message: '要求の形式が正しくありません。',
  });
});
