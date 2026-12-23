import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { ClockResponse } from '../src/shared/api.ts';
import { startServer, type TestServer } from './support/server.ts';

const projectDir = path.resolve(import.meta.dirname, '..');
let appDir: string;
let servers: TestServer[] = [];

// 本物の dist に触れないように、アプリを一時フォルダーに写して動かす
beforeEach(() => {
  appDir = mkdtempSync(path.join(tmpdir(), 'otoniwa-'));
  cpSync(path.join(projectDir, 'src'), path.join(appDir, 'src'), { recursive: true });
  cpSync(path.join(projectDir, 'package.json'), path.join(appDir, 'package.json'));
  symlinkSync(path.join(projectDir, 'node_modules'), path.join(appDir, 'node_modules'), 'junction');
});

afterEach(async () => {
  for (const server of servers) await server.stop();
  servers = [];
  rmSync(appDir, { recursive: true, force: true });
});

function build(): void {
  mkdirSync(path.join(appDir, 'dist'));
  writeFileSync(path.join(appDir, 'dist', 'index.html'), '<title>画面</title>');
}

function npmStart(args: string[]) {
  // Windows の npm はシェルを通さないと動かない
  return spawnSync('npm', ['start', '--', ...args], {
    cwd: appDir,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    timeout: 20_000,
  });
}

async function start(args: string[], env?: NodeJS.ProcessEnv): Promise<TestServer> {
  const server = await startServer({ args, appDir, env });
  servers.push(server);
  return server;
}

describe('起動できないときは、理由を表示して終わる', () => {
  test('画面がビルドされていない', () => {
    const result = npmStart([]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('npm run build を実行してください');
  });

  test.each(['2027-02-30T00:00:00', 'あした'])('--now %s', (now) => {
    build();
    const result = npmStart(['--now', now]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--now には');
    expect(result.stderr).toContain(now);
  });

  test('ポートが使われている', async () => {
    build();
    const { url } = await start(['--port', '0']);
    const result = npmStart(['--port', new URL(url).port]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('すでに使われています');
  });

  test('この端末にないアドレスを指定した', () => {
    build();
    const result = npmStart(['--host', '203.0.113.1']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('203.0.113.1 のポート3000で受け付けを始められません');
  });
});

describe('起動', () => {
  test('--port で指定したポートで受け付ける', async () => {
    build();
    const first = await start(['--port', '0']);
    const { port } = new URL(first.url);
    await first.stop();
    const second = await start(['--port', port]);
    expect(new URL(second.url).port).toBe(port);
    expect((await fetch(`${second.url}/`)).status).toBe(200);
  });

  const lanAddress = Object.values(networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .find((address) => address.family === 'IPv4' && !address.internal)?.address;

  test.skipIf(!lanAddress)(
    'ほかの端末から使うアドレスでも受け付け、そのURLを表示する',
    async () => {
      build();
      const { url, output } = await start(['--port', '0']);
      const lanUrl = `http://${lanAddress}:${new URL(url).port}/`;
      expect(new URL(url).hostname).toBe('localhost');
      await expect.poll(output).toContain(`同じネットワークの端末から開くとき: ${lanUrl}`);
      expect((await fetch(`${lanUrl}api/clock`)).status).toBe(200);
    },
  );

  test.skipIf(!lanAddress)('--host で指定したアドレスだけで受け付ける', async () => {
    build();
    const { url } = await start(['--port', '0', '--host', '127.0.0.1']);
    expect(new URL(url).hostname).toBe('127.0.0.1');
    expect((await fetch(`${url}/api/clock`)).status).toBe(200);
    await expect(fetch(`http://${lanAddress}:${new URL(url).port}/api/clock`)).rejects.toThrow();
  });

  test('サーバーのタイムゾーンが違っても、日本時間を返す', async () => {
    build();
    const { url } = await start(['--port', '0'], { TZ: 'America/New_York' });
    const response = await fetch(`${url}/api/clock`);
    const { now } = (await response.json()) as ClockResponse;
    expect(now).toMatch(/\+09:00$/);
    expect(Math.abs(Date.parse(now) - Date.now())).toBeLessThan(5_000);
  });
});
