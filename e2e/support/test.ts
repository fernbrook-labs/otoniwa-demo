import { test as base } from '@playwright/test';
import { startServer, type TestServer } from '../../tests/support/server.ts';

interface Options {
  /** サーバーで固定する日時。null なら実時刻で動かす */
  now: string | null;
}

interface Fixtures {
  /** この試験だけが使うサーバー */
  server: TestServer;
}

export const test = base.extend<Options & Fixtures>({
  now: ['2027-01-16T12:15:00', { option: true }],
  server: async ({ now }, use) => {
    const fixed = now === null ? [] : ['--now', now];
    const server = await startServer({ args: ['--host', '127.0.0.1', '--port', '0', ...fixed] });
    await use(server);
    await server.stop();
  },
  baseURL: async ({ server }, use) => {
    await use(server.url);
  },
});

export { expect } from '@playwright/test';
