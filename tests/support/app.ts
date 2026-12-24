import path from 'node:path';
import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, expect } from 'vitest';
import { createApp } from '../../src/server/app.ts';
import { fixedClock } from '../../src/server/clock.ts';
import { type Database, openDatabase } from '../../src/server/database.ts';
import { resetEvaluationDatabase } from '../../src/server/evaluation.ts';
import type { ReservationDetailResponse } from '../../src/shared/api.ts';
import { dumpTables, makeTemporaryDir, removeDir } from './database.ts';

/** 評価に使う日時 */
export const NOW = '2027-01-16T12:15:00+09:00';

export interface TestApp {
  db: Database;
  /** 要求を送る。文字列を渡すと、そのURLを取得する */
  inject: (options: string | InjectOptions) => Promise<LightMyRequestResponse>;
  /** 確定操作の要求を送る。番号を渡さなければ、新しい番号を付ける */
  post: (url: string, body: object, key?: string) => Promise<LightMyRequestResponse>;
}

/**
 * 試験ごとに、R0001からR0007までが入った評価用のDBを作り、終わったら消す。
 *
 * open を何度も呼ぶと、同じDBを使う別のアプリを、別の接続や別の時刻で開ける。
 */
export function setUpEvaluation(): { open: (now?: string) => TestApp } {
  let dir = '';
  const closers: (() => Promise<void>)[] = [];

  beforeEach(() => {
    dir = makeTemporaryDir();
    resetEvaluationDatabase(path.join(dir, 'evaluation.db'));
  });

  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
    removeDir(dir);
  });

  return {
    open(now = NOW) {
      const file = path.join(dir, 'evaluation.db');
      const db = openDatabase(file, { purpose: 'evaluation', create: false });
      const app = createApp({ clock: fixedClock(now), db, clientDir: import.meta.dirname });
      closers.push(async () => {
        await app.close();
        db.close();
      });
      const inject: TestApp['inject'] = (options) => app.inject(options);
      return {
        db,
        inject,
        post: (url, body, key = createKey()) =>
          inject({ method: 'POST', url, headers: { 'idempotency-key': key }, payload: body }),
      };
    },
  };
}

export async function readDetail(app: TestApp, number: string): Promise<ReservationDetailResponse> {
  return (await app.inject(`/api/reservations/${number}`)).json();
}

/** send で送った要求が拒否され、DBが何も変わらないことを確かめる。応答の本文を返す。 */
export async function expectNoEffect(
  { db }: TestApp,
  status: number,
  send: () => Promise<LightMyRequestResponse>,
) {
  const before = dumpTables(db);
  const response = await send();
  expect(response.statusCode).toBe(status);
  expect(dumpTables(db)).toEqual(before);
  return response.json();
}

let keyCount = 0;

/** 確定操作の番号。呼ぶたびに違うものになる。 */
export function createKey(): string {
  keyCount += 1;
  return keyCount.toString(16).padStart(32, '0');
}
