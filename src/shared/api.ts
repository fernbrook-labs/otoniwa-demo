import type { RoomId } from './rooms.ts';

/** 画面とサーバーがやり取りするデータの形。 */

export const RESERVATION_STATUSES = ['reserved', 'in_use', 'settled', 'cancelled'] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];
export const PAYMENT_METHODS = ['cash', 'card'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface Reservation {
  /** 「R0001」の形の予約番号 */
  number: string;
  /** 更新のたびに増える。古い画面からの更新を見分けるために使う */
  version: number;
  status: ReservationStatus;
  room: RoomId;
  date: string;
  startTime: string;
  endTime: string;
  groupName: string;
  people: number;
  memo: string;
  /** 確定したときの料金（円） */
  price: number;
  createdAt: string;
  checkedInAt: string | null;
  settledAt: string | null;
  paymentMethod: PaymentMethod | null;
  cancelReason: string | null;
}

/** 変更できる項目と、それで決まる終了時刻と料金。 */
export type ReservationContent = Pick<
  Reservation,
  'date' | 'startTime' | 'endTime' | 'room' | 'people' | 'groupName' | 'memo' | 'price'
>;

/** 変更する前と、したあとの内容。変わらなかった項目も入れる。 */
export interface ReservationChanges {
  before: ReservationContent;
  after: ReservationContent;
}

export type ReservationEventType = 'created' | 'changed' | 'cancelled' | 'checked_in' | 'settled';

/** 予約の操作履歴の1件。 */
export interface ReservationEvent {
  id: number;
  type: ReservationEventType;
  occurredAt: string;
  /** 変更のときだけある */
  changes?: ReservationChanges;
}

export interface Maintenance {
  id: number;
  version: number;
  room: RoomId;
  date: string;
  startTime: string;
  endTime: string;
  reason: string;
  createdAt: string;
  releasedAt: string | null;
}

/** GET /api/clock */
export interface ClockResponse {
  /** サーバーの現在日時 */
  now: string;
  /** 日時を固定しているか。固定中は、画面の時計も進めない */
  fixed: boolean;
}

/** GET /api/ledger?date= 予約と整備は、どちらも開始時刻、室名の順 */
export interface LedgerResponse {
  date: string;
  /** キャンセルを除く予約の数。整備は数えない */
  reservationCount: number;
  /** 利用中の予約がある室の数 */
  roomsInUse: number;
  reservations: Reservation[];
  maintenances: Maintenance[];
}

/** GET /api/reservations?keyword=&from=&to=&status= 利用日、開始時刻、室名、予約番号の順 */
export interface ReservationSearchResponse {
  reservations: Reservation[];
}

/** GET /api/reservations/{予約番号} */
export interface ReservationDetailResponse {
  reservation: Reservation;
  /** 日時の順。同じ日時なら、記録した順 */
  events: ReservationEvent[];
  /** 同じ部屋で利用中のまま、精算が済んでいない予約。予約済のときだけ調べ、なければ null */
  unsettled: Reservation | null;
}

/** 条件に合う空室。 */
export interface AvailableRoom {
  room: RoomId;
  /** その条件で使うときの総額（円） */
  price: number;
}

/**
 * GET /api/availability?date=&startTime=&durationMinutes=&people= 空室は、料金、室名の順
 *
 * excluding に予約番号を付けると、その予約の枠を空いているとみなす。変更するときに使う。
 */
export interface AvailabilityResponse {
  rooms: AvailableRoom[];
}

/** 既にある予約や整備を更新する要求に、必ず付ける項目。 */
export interface ExpectedVersion {
  /** 画面が見ていた版。いまの版と違えば、競合になる */
  expectedVersion: number;
}

/**
 * 更新したあとの予約。
 *
 * POST /api/reservations 要求は ReservationInput
 * POST /api/reservations/{予約番号}/change 要求は ReservationInput と ExpectedVersion
 * POST /api/reservations/{予約番号}/cancel 要求は、理由の reason と ExpectedVersion
 * POST /api/reservations/{予約番号}/check-in 要求は ExpectedVersion
 * POST /api/reservations/{予約番号}/settle 要求は、支払方法の paymentMethod と ExpectedVersion
 */
export interface ReservationResponse {
  reservation: Reservation;
}

/** GET /api/maintenances?date= 解除したものを除き、開始時刻、室名の順 */
export interface MaintenanceListResponse {
  maintenances: Maintenance[];
}

/**
 * 整備の1件。解除したものも読める。更新したあとの応答も、この形になる。
 *
 * GET /api/maintenances/{id}
 * POST /api/maintenances 要求は MaintenanceInput
 * POST /api/maintenances/{id}/release 要求は ExpectedVersion
 */
export interface MaintenanceResponse {
  maintenance: Maintenance;
}

/** 精算の1件。売上の明細とCSVの1行に当たる。 */
export interface Settlement {
  /** 予約番号 */
  number: string;
  settledAt: string;
  room: RoomId;
  paymentMethod: PaymentMethod;
  /** 受け取った金額（円） */
  amount: number;
}

/** GET /api/sales?date= 精算した日で集める。利用日が別の日の予約も入る */
export interface SalesResponse {
  settlementCount: number;
  cashTotal: number;
  cardTotal: number;
  total: number;
  /** 精算日時、予約番号の順 */
  settlements: Settlement[];
}

/** GET /api/operations/{確定操作の番号} */
export interface OperationResponse<T = unknown> {
  /** その操作への応答。まだ反映されていなければ null */
  response: T | null;
}

export type ErrorCode =
  'bad_request' | 'not_found' | 'conflict' | 'not_allowed' | 'invalid_input' | 'server_error';

export interface ErrorResponse {
  code: ErrorCode;
  /** 画面にそのまま出せる文 */
  message: string;
  /** 入力欄ごとの理由 */
  fields?: Record<string, string>;
}
