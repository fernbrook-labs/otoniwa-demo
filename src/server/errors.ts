import type { ErrorCode, ErrorResponse } from '../shared/api.ts';

/** サーバーやコマンドを始められない理由。message をそのまま利用者に見せる。 */
export class StartupError extends Error {}

const STATUS_CODES: Record<ErrorCode, number> = {
  bad_request: 400,
  not_found: 404,
  conflict: 409,
  not_allowed: 409,
  invalid_input: 422,
  server_error: 500,
};

/** APIが返すエラー。message は、画面にそのまま出せる文にする。 */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly body: ErrorResponse;

  constructor(code: ErrorCode, message: string, fields?: Record<string, string>) {
    super(message);
    this.statusCode = STATUS_CODES[code];
    this.body = fields ? { code, message, fields } : { code, message };
  }
}

/** 入力の誤り。fields に、欄ごとの理由を入れる。 */
export function invalidInput(fields: Record<string, string>): ApiError {
  return new ApiError('invalid_input', '入力内容を確かめてください。', fields);
}

/** その番号の予約がない。 */
export function reservationNotFound(): ApiError {
  return new ApiError('not_found', 'この番号の予約は見つかりません。');
}

/** その番号の整備がない。 */
export function maintenanceNotFound(): ApiError {
  return new ApiError('not_found', 'この整備は見つかりません。');
}

/** 枠の重なりか、古い画面からの操作。 */
export function conflict(): ApiError {
  return new ApiError('conflict', '別の操作で予約状況が変わりました');
}
