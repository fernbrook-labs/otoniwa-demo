import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyError, type FastifyInstance, type FastifyRequest } from 'fastify';
import {
  type AvailabilityResponse,
  type ClockResponse,
  type LedgerResponse,
  type MaintenanceListResponse,
  type MaintenanceResponse,
  type OperationResponse,
  PAYMENT_METHODS,
  type PaymentMethod,
  type Reservation,
  type ReservationDetailResponse,
  type ReservationResponse,
  type ReservationSearchResponse,
  type SalesResponse,
} from '../shared/api.ts';
import {
  type BookingConditions,
  checkBookingConditions,
  parseReservationInput,
  type ReservationInput,
} from '../shared/booking.ts';
import { checkCancellable, parseCancelReason } from '../shared/cancellation.ts';
import { checkChangeable } from '../shared/changes.ts';
import { checkCheckInable } from '../shared/check-in.ts';
import { DATE_FORMAT_ERROR, isDate } from '../shared/datetime.ts';
import {
  checkReleasable,
  type MaintenanceInput,
  parseMaintenanceInput,
} from '../shared/maintenance.ts';
import { checkSettleable, PAYMENT_METHOD_ERROR } from '../shared/payment.ts';
import { SCREENS } from '../shared/screens.ts';
import { checkSearchConditions, type SearchConditions } from '../shared/search.ts';
import { trimText } from '../shared/text.ts';
import { findAvailableRooms } from './availability.ts';
import type { Clock } from './clock.ts';
import type { Database } from './database.ts';
import { ApiError, conflict, invalidInput } from './errors.ts';
import { readLedger } from './ledger.ts';
import {
  createMaintenance,
  listMaintenances,
  readMaintenance,
  releaseMaintenance,
} from './maintenances.ts';
import { findResponse, runOnce } from './operations.ts';
import {
  cancelReservation,
  changeReservation,
  checkInReservation,
  createReservation,
  findUnsettled,
  listSettlements,
  parseNumber,
  readReservation,
  readReservationDetail,
  searchReservations,
  settleReservation,
} from './reservations.ts';
import { readSales, toCsv } from './sales.ts';

interface AppOptions {
  clock: Clock;
  db: Database;
  /** ビルドした画面のフォルダー */
  clientDir: string;
}

/** 予約番号が入る経路。 */
interface ByNumber {
  Params: { number: string };
}

/** 整備の id が入る経路。 */
interface ById {
  Params: { id: string };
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
    return { rooms: findAvailableRooms(db, conditions, readExcluding(request.query)) };
  });

  app.get(
    '/api/reservations',
    (request): ReservationSearchResponse => ({
      reservations: searchReservations(db, readSearch(request.query)),
    }),
  );

  app.get<ByNumber>(
    '/api/reservations/:number',
    (request): ReservationDetailResponse => readReservationDetail(db, request.params.number),
  );

  app.post(
    '/api/reservations',
    (request): ReservationResponse =>
      update(request, (now) => ({
        reservation: createReservation(db, readInput(request.body, now), now),
      })),
  );

  app.post<ByNumber>('/api/reservations/:number/change', (request) =>
    updateReservation(request, checkChangeable, (reservation, now) =>
      changeReservation(db, reservation, readInput(request.body, now), now),
    ),
  );

  app.post<ByNumber>('/api/reservations/:number/cancel', (request) =>
    updateReservation(request, checkCancellable, (reservation, now) =>
      cancelReservation(db, reservation, readCancelReason(request.body), now),
    ),
  );

  app.post<ByNumber>('/api/reservations/:number/check-in', (request) =>
    updateReservation(
      request,
      (reservation, now) => checkCheckInable(reservation, now, findUnsettled(db, reservation.room)),
      (reservation, now) => checkInReservation(db, reservation, now),
    ),
  );

  app.post<ByNumber>('/api/reservations/:number/settle', (request) =>
    updateReservation(request, checkSettleable, (reservation, now) =>
      settleReservation(db, reservation, readPaymentMethod(request.body), now),
    ),
  );

  app.get(
    '/api/maintenances',
    (request): MaintenanceListResponse => ({
      maintenances: listMaintenances(db, readDate(request.query)),
    }),
  );

  app.get<ById>(
    '/api/maintenances/:id',
    (request): MaintenanceResponse => ({ maintenance: readMaintenance(db, request.params.id) }),
  );

  app.post(
    '/api/maintenances',
    (request): MaintenanceResponse =>
      update(request, (now) => ({
        maintenance: createMaintenance(db, readMaintenanceInput(request.body, now), now),
      })),
  );

  app.post<ById>(
    '/api/maintenances/:id/release',
    (request): MaintenanceResponse =>
      updateExisting(
        request,
        () => readMaintenance(db, request.params.id),
        checkReleasable,
        (maintenance, now) => ({ maintenance: releaseMaintenance(db, maintenance, now) }),
      ),
  );

  app.get('/api/sales', (request): SalesResponse => readSales(db, readDate(request.query)));

  app.get('/api/sales/csv', (request, reply) => {
    const date = readDate(request.query);
    const csv = toCsv(listSettlements(db, date));
    return reply
      .type('text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="sales-${date}.csv"`)
      .send(csv);
  });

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

  /** 既にあるものを更新する。画面が見ていた版と違うか、check が理由を返せば、何もせずに拒否する。 */
  function updateExisting<T extends { version: number }, R>(
    request: FastifyRequest,
    read: () => T,
    check: (target: T, now: string) => string | null,
    work: (target: T, now: string) => R,
  ): R {
    return update(request, (now) => {
      const expectedVersion = readVersion(request.body);
      const target = read();
      if (target.version !== expectedVersion) throw conflict();
      const reason = check(target, now);
      if (reason) throw new ApiError('not_allowed', reason);
      return work(target, now);
    });
  }

  function updateReservation(
    request: FastifyRequest<ByNumber>,
    check: (reservation: Reservation, now: string) => string | null,
    work: (reservation: Reservation, now: string) => Reservation,
  ): ReservationResponse {
    return updateExisting(
      request,
      () => readReservation(db, request.params.number),
      check,
      (reservation, now) => ({ reservation: work(reservation, now) }),
    );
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
    date: textOf(date),
    startTime: textOf(startTime),
    durationMinutes: Number(durationMinutes),
    people: Number(people),
  };
  const errors = checkBookingConditions(conditions, now);
  if (errors) throw invalidInput(errors);
  return conditions;
}

/** 空いているとみなす予約の id。指定がなければ null。 */
function readExcluding(query: unknown): number | null {
  const { excluding } = query as Record<string, unknown>;
  if (excluding === undefined) return null;
  const id = typeof excluding === 'string' ? parseNumber(excluding) : null;
  if (id === null) throw badRequest();
  return id;
}

/** 画面が見ていた、予約や整備の版。 */
function readVersion(body: unknown): number {
  const { expectedVersion } = readObject(body);
  if (typeof expectedVersion !== 'number' || !Number.isInteger(expectedVersion)) {
    throw badRequest();
  }
  return expectedVersion;
}

function readObject(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null) throw badRequest();
  return body as Record<string, unknown>;
}

/** 登録や変更をする予約の内容。型の違う値は、検査で誤りになる。 */
function readInput(body: unknown, now: string): ReservationInput {
  const values = readObject(body);
  const count = (name: string) => (typeof values[name] === 'number' ? values[name] : Number.NaN);
  const draft = {
    date: textOf(values.date),
    startTime: textOf(values.startTime),
    durationMinutes: count('durationMinutes'),
    people: count('people'),
    room: textOf(values.room),
    groupName: textOf(values.groupName),
    memo: textOf(values.memo),
  };
  const { input, errors } = parseReservationInput(draft, now);
  if (errors) throw invalidInput(errors);
  return input;
}

/** 追加する整備の内容。型の違う値は、検査で誤りになる。 */
function readMaintenanceInput(body: unknown, now: string): MaintenanceInput {
  const { room, date, startTime, endTime, reason } = readObject(body);
  const draft = {
    room: textOf(room),
    date: textOf(date),
    startTime: textOf(startTime),
    endTime: textOf(endTime),
    reason: textOf(reason),
  };
  const { input, errors } = parseMaintenanceInput(draft, now);
  if (errors) throw invalidInput(errors);
  return input;
}

/** 文字列でない値は、省いたときと同じ空文字にする。 */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function readCancelReason(body: unknown): string {
  const { reason, error } = parseCancelReason(textOf(readObject(body).reason));
  if (error !== null) throw invalidInput({ reason: error });
  return reason;
}

function readPaymentMethod(body: unknown): PaymentMethod {
  const { paymentMethod } = readObject(body);
  const method = PAYMENT_METHODS.find((value) => value === paymentMethod);
  if (!method) throw invalidInput({ paymentMethod: PAYMENT_METHOD_ERROR });
  return method;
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
