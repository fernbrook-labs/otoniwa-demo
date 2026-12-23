import path from 'node:path';
import { test as base } from '@playwright/test';
import { type Database, openDatabase } from '../../src/server/database.ts';
import { resetEvaluationDatabase } from '../../src/server/evaluation.ts';
import { makeTemporaryDir, removeDir } from '../../tests/support/database.ts';
import { startServer } from '../../tests/support/server.ts';

interface Options {
  /** サーバーで固定する日時。null なら実時刻で動かす */
  now: string | null;
}

interface AppServer {
  url: string;
  stop(): Promise<void>;
  /** 同じポートと同じDBで起動し直す */
  restart(): Promise<void>;
}

interface Fixtures {
  /** この試験だけが使うDBのファイル。評価用の予約データが入っている */
  databaseFile: string;
  /** サーバーとは別の接続。画面を通さずに予約や整備を足すときに使う */
  db: Database;
  /** この試験だけが使うサーバー */
  server: AppServer;
}

export const test = base.extend<Options & Fixtures>({
  now: ['2027-01-16T12:15:00', { option: true }],
  // biome-ignore lint/correctness/noEmptyPattern: Playwright は、分割代入で書いた引数しか受け付けない
  databaseFile: async ({}, use) => {
    const dir = makeTemporaryDir();
    const file = path.join(dir, 'evaluation.db');
    resetEvaluationDatabase(file);
    await use(file);
    removeDir(dir);
  },
  db: async ({ databaseFile }, use) => {
    const db = openDatabase(databaseFile, { purpose: 'evaluation', create: false });
    await use(db);
    db.close();
  },
  server: async ({ now, databaseFile }, use) => {
    const start = (port: string) => {
      const fixed = now === null ? [] : ['--now', now];
      const args = ['--host', '127.0.0.1', '--port', port, '--db', databaseFile, ...fixed];
      return startServer({ args });
    };
    let running = await start('0');
    const { url } = running;
    await use({
      url,
      stop: () => running.stop(),
      async restart() {
        await running.stop();
        running = await start(new URL(url).port);
      },
    });
    await running.stop();
  },
  baseURL: async ({ server }, use) => {
    await use(server.url);
  },
});

export { expect } from '@playwright/test';
