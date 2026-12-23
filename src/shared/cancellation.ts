import type { Reservation } from './api.ts';
import { checkText, trimText } from './text.ts';

/** 予約のキャンセルの決まり。画面とサーバーの両方で使う。 */

export const CANCEL_REASON_LENGTH = 100;

/** 予約をキャンセルできない理由。キャンセルできれば null。開始時刻を過ぎていてもよい。 */
export function checkCancellable({ status }: Reservation): string | null {
  return status === 'reserved' ? null : 'キャンセルできるのは、予約済の予約だけです。';
}

type ParsedReason = { reason: string; error: null } | { reason: null; error: string };

/** 入力した理由を確かめる。正しければ、前後の空白を除いた理由を返す。 */
export function parseCancelReason(text: string): ParsedReason {
  const reason = trimText(text);
  const rule = { name: 'キャンセルの理由', limit: CANCEL_REASON_LENGTH, isRequired: true };
  const error = checkText(reason, rule);
  return error === null ? { reason, error } : { reason: null, error };
}
