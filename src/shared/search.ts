import { RESERVATION_STATUSES } from './api.ts';
import { DATE_FORMAT_ERROR, isDate } from './datetime.ts';

/** 予約を探す条件の決まり。画面とサーバーの両方で使う。 */

/** 予約を探す条件。空文字の項目では絞り込まない。 */
export interface SearchConditions {
  /** 予約番号の全体か、団体名の一部 */
  keyword: string;
  /** 利用日の範囲。両端の日を含む */
  from: string;
  to: string;
  status: string;
}

export const NO_CONDITIONS: SearchConditions = { keyword: '', from: '', to: '', status: '' };

/** 正しくない項目と、その理由。 */
export type SearchErrors = Partial<Record<keyof SearchConditions, string>>;

/** 条件が正しくない理由を、項目ごとに返す。すべて正しければ null。 */
export function checkSearchConditions({ from, to, status }: SearchConditions): SearchErrors | null {
  const errors: SearchErrors = {};
  if (from && !isDate(from)) errors.from = DATE_FORMAT_ERROR;
  if (to && !isDate(to)) {
    errors.to = DATE_FORMAT_ERROR;
  } else if (to && !errors.from && to < from) {
    errors.to = '始まりより前の日付です。';
  }
  if (status && !RESERVATION_STATUSES.some((name) => name === status)) {
    errors.status = `状態は、${RESERVATION_STATUSES.join('、')}のどれかを指定してください。`;
  }
  return Object.keys(errors).length > 0 ? errors : null;
}
