import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { ClockResponse, ErrorResponse } from '../shared/api.ts';
import { SCREENS } from '../shared/screens.ts';
import type { Clock } from './clock.ts';

interface AppOptions {
  clock: Clock;
  /** ビルドした画面のフォルダー */
  clientDir: string;
}

export function createApp({ clock, clientDir }: AppOptions): FastifyInstance {
  const app = Fastify();

  app.addHook('onRequest', async (request, reply) => {
    if (isApi(request.url)) reply.header('Cache-Control', 'no-store');
  });

  app.get('/api/clock', (): ClockResponse => ({ now: clock.now(), fixed: clock.fixed }));

  app.register(fastifyStatic, { root: clientDir, index: false });
  for (const { path } of SCREENS) {
    app.get(path, (_request, reply) => reply.sendFile('index.html'));
  }

  // 静的ファイルの経路は /api/… へのGETも受けるので、見つからないときの応答はここで分ける
  app.setNotFoundHandler((request, reply) => {
    reply.code(404);
    if (!isApi(request.url)) return reply.type('text/plain; charset=utf-8').send('見つかりません');
    const error: ErrorResponse = { code: 'not_found', message: '見つかりません' };
    return reply.send(error);
  });

  return app;
}

function isApi(url: string): boolean {
  return /^\/api(\/|\?|$)/.test(url);
}
