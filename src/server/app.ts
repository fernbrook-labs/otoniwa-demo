import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyError, type FastifyInstance, type FastifyRequest } from 'fastify';
import type {
  AvailabilityResponse,
  ClockResponse,
  LedgerResponse,
  OperationResponse,
  ReservationDetailResponse,
  ReservationResponse,
  ReservationSearchResponse,
} from '../shared/api.ts';
import {
  type BookingConditions,
  checkBookingConditions,
  parseReservationInput,
  type ReservationInput,
} from '../shared/booking.ts';
import { DATE_FORMAT_ERROR, isDate } from '../shared/datetime.ts';
import { SCREENS } from '../shared/screens.ts';
import { checkSearchConditions, type SearchConditions } from '../shared/search.ts';
import { trimText } from '../shared/text.ts';
import { findAvailableRooms } from './availability.ts';
import type { Clock } from './clock.ts';
import type { Database } from './database.ts';
import { ApiError, invalidInput } from './errors.ts';
import { readLedger } from './ledger.ts';
import { findResponse, runOnce } from './operations.ts';
import { createReservation, readReservationDetail, searchReservations } from './reservations.ts';

interface AppOptions {
  clock: Clock;
  db: Database;
  /** ビルドした画面のフォルダー */
  clientDir: string;
}

export function createApp({ clock, db, clientDir }: AppOptions): FastifyInstance {
  const app = Fastify();

  app.addHook('onRequest', async (request, reply) => {
    if (isApi(request.url)) reply.header('Cache-Control', 'no-store');
  });

  app.get('/api/clock', (): ClockResponse => ({ now: clock.now(), fixed: clock.fixed }));
  app.get('/api/ledger', (request): LedgerResponse => readLedger(db, readDate(request.query)));

  app.get('/api/availability', (request): AvailabilityResponse => {
    const conditions = readConditions(request.query, clock.now());
    return { rooms: findAvailableRooms(db, conditions) };
  });

  app.get(
    '/api/reservations',
    (request): ReservationSearchResponse => ({
      reservations: searchReservations(db, readSearch(request.query)),
    }),
  );

  app.get<{ Params: { number: string } }>(
    '/api/reservations/:number',
    (request): ReservationDetailResponse => {
      const detail = readReservationDetail(db, request.params.number);
      if (!detail) throw new ApiError('not_found', 'この番号の予約は見つかりません。');
      return detail;
    },
  );

  app.post(
    '/api/reservations',
    (request): ReservationResponse =>
      update(request, (now) => ({
        reservation: createReservation(db, readInput(request.body, now), now),
      })),
  );

  app.get<{ Params: { key: string } }>(
    '/api/operations/:key',
    (request): OperationResponse => ({ response: findResponse(db, request.params.key) }),
  );

  // 決めた経路のほかは、静的ファイルの処理に渡さずに404にする
  app.all('/api/*', (_request, reply) => reply.callNotFound());

  app.register(fastifyStatic, { root: clientDir, index: false });
  for (const { path } of SCREENS) {
    app.get(path, (_request, reply) => reply.sendFile('index.html'));
  }

  app.setNotFoundHandler((request, reply) => {
    if (isApi(request.url)) throw new ApiError('not_found', '見つかりません');
    return reply.code(404).type('text/plain; charset=utf-8').send('見つかりません');
  });

  app.setErrorHandler<FastifyError>((error, request, reply) => {
    if (!isApi(request.url)) return reply.send(error);
    const { statusCode, body } = toApiError(error);
    return reply.code(statusCode).send(body);
  });

  return app;

  /** 更新の要求を1回だけ反映する。番号は、画面が確定操作ごとに作って付ける。 */
  function update<T>(request: FastifyRequest, work: (now: string) => T): T {
    const key = request.headers['idempotency-key'];
    if (typeof key !== 'string' || !/^[0-9a-f]{32}$/.test(key)) throw badRequest();
    return runOnce(db, clock, { key, request: [request.url, request.body] }, work);
  }
}

function isApi(url: string): boolean {
  return /^\/api(\/|\?|$)/.test(url);
}

/** 決めた形のエラーにそろえる。予想していないエラーの中身は、記録するだけで画面には出さない。 */
function toApiError(error: FastifyError | ApiError): ApiError {
  if (error instanceof ApiError) return error;
  if (error.statusCode && error.statusCode < 500) {
    return badRequest();
  }
  console.error(error);
  return new ApiError('server_error', 'サーバーで問題が起きました。もう一度お試しください。');
}

function badRequest(): ApiError {
  return new ApiError('bad_request', '要求の形式が正しくありません。');
}

/** 空室を探す条件。文字列でない値や、数にならない値は、検査で誤りになる。 */
function readConditions(query: unknown, now: string): BookingConditions {
  const { date, startTime, durationMinutes, people } = query as Record<string, unknown>;
  const conditions = {
    date: typeof date === 'string' ? date : '',
    startTime: typeof startTime === 'string' ? startTime : '',
    durationMinutes: Number(durationMinutes),
    people: Number(people),
  };
  const errors = checkBookingConditions(conditions, now);
  if (errors) throw invalidInput(errors);
  return conditions;
}

/** 登録する予約の内容。型の違う値は、検査で誤りになる。 */
function readInput(body: unknown, now: string): ReservationInput {
  if (typeof body !== 'object' || body === null) throw badRequest();
  const values = body as Record<string, unknown>;
  const text = (name: string) => (typeof values[name] === 'string' ? values[name] : '');
  const count = (name: string) => (typeof values[name] === 'number' ? values[name] : Number.NaN);
  const draft = {
    date: text('date'),
    startTime: text('startTime'),
    durationMinutes: count('durationMinutes'),
    people: count('people'),
    room: text('room'),
    groupName: text('groupName'),
    memo: text('memo'),
  };
  const { input, errors } = parseReservationInput(draft, now);
  if (errors) throw invalidInput(errors);
  return input;
}

/** 予約を探す条件。省いた項目は、空文字と同じに扱う。 */
function readSearch(query: unknown): SearchConditions {
  const values = query as Record<string, unknown>;
  const text = (name: keyof SearchConditions) => {
    const value = values[name] ?? '';
    if (typeof value !== 'string') throw badRequest();
    return value;
  };
  const conditions = {
    keyword: trimText(text('keyword')),
    from: text('from'),
    to: text('to'),
    status: text('status'),
  };
  const errors = checkSearchConditions(conditions);
  if (errors) throw invalidInput(errors);
  return conditions;
}

function readDate(query: unknown): string {
  const { date } = query as { date?: unknown };
  if (typeof date === 'string' && isDate(date)) return date;
  throw invalidInput({ date: DATE_FORMAT_ERROR });
}
