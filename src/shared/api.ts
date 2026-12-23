/** 画面とサーバーがやり取りするデータの形。 */

/** GET /api/clock */
export interface ClockResponse {
  /** サーバーの現在日時 */
  now: string;
  /** 日時を固定しているか。固定中は、画面の時計も進めない */
  fixed: boolean;
}

export type ErrorCode = 'not_found';

export interface ErrorResponse {
  code: ErrorCode;
  /** 画面にそのまま出せる文 */
  message: string;
  /** 入力欄ごとの理由 */
  fields?: Record<string, string>;
}
