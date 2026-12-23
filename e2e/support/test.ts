import path from 'node:path';
import { test as base } from '@playwright/test';
import { resetEvaluationDatabase } from '../../src/server/evaluation.ts';
import { makeTemporaryDir, removeDir } from '../../tests/support/database.ts';
import { startServer, type TestServer } from '../../tests/support/server.ts';

interface Options {
  /** サーバーで固定する日時。null なら実時刻で動かす */
  now: string | null;
}

interface Fixtures {
  /** この試験だけが使うサーバー。評価用の予約データが入っている */
  server: TestServer;
}

export const test = base.extend<Options & Fixtures>({
  now: ['2027-01-16T12:15:00', { option: true }],
  server: async ({ now }, use) => {
    const dir = makeTemporaryDir();
    const db = path.join(dir, 'evaluation.db');
    resetEvaluationDatabase(db);
    const fixed = now === null ? [] : ['--now', now];
    const args = ['--host', '127.0.0.1', '--port', '0', '--db', db, ...fixed];
    const server = await startServer({ args });
    await use(server);
    await server.stop();
    removeDir(dir);
  },
  baseURL: async ({ server }, use) => {
    await use(server.url);
  },
});

export { expect } from '@playwright/test';
