import { existsSync } from 'node:fs';
import { type AddressInfo, isIPv6 } from 'node:net';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { createApp } from './app.ts';
import { fixedClock, systemClock } from './clock.ts';
import { readOptions, type ServerOptions, StartupError } from './options.ts';

const clientDir = path.resolve(import.meta.dirname, '../../dist');

async function start(): Promise<void> {
  const options = readOptions(process.argv.slice(2));
  // ビルドが途中で失敗すると空の dist が残るので、フォルダーではなくファイルを調べる
  if (!existsSync(path.join(clientDir, 'index.html'))) {
    throw new StartupError(
      '画面がまだビルドされていません。先に npm run build を実行してください。',
    );
  }

  const clock = options.now ? fixedClock(options.now) : systemClock;
  const app = createApp({ clock, clientDir });
  const port = await listen(app, options);

  if (clock.fixed) console.log(`日時を固定しています: ${clock.now()}`);
  const [url, ...others] = hostNames(options.host).map((name) => `http://${name}:${port}/`);
  console.log(`音庭を起動しました: ${url}`);
  for (const other of others) console.log(`同じネットワークの端末から開くとき: ${other}`);

  const stop = () => app.close().then(() => process.exit(0));
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

/** 待ち受けを始めて、実際に使っているポートを返す。 */
async function listen(app: FastifyInstance, { port, host }: ServerOptions): Promise<number> {
  try {
    await app.listen({ port, host });
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    throw new StartupError(
      code === 'EADDRINUSE'
        ? `ポート${port}はすでに使われています。--port で別の番号を指定してください。`
        : `${host} のポート${port}で受け付けを始められません（${code}）。--host と --port を確かめてください。`,
    );
  }
  return (app.server.address() as AddressInfo).port;
}

/** 画面を開くときのホスト名。先頭はこの端末で使うもの、残りはほかの端末で使うもの。 */
function hostNames(host: string): string[] {
  if (host !== '0.0.0.0') return [isIPv6(host) ? `[${host}]` : host];
  const addresses = Object.values(networkInterfaces()).flatMap((list) => list ?? []);
  const others = addresses.filter(({ family, internal }) => family === 'IPv4' && !internal);
  return ['localhost', ...others.map(({ address }) => address)];
}

start().catch((error: unknown) => {
  console.error(error instanceof StartupError ? error.message : error);
  process.exit(1);
});
