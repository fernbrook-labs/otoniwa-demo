import { RESERVATION_STATUSES } from '../shared/api.ts';
import { isDate } from '../shared/datetime.ts';
import type { SearchConditions } from '../shared/search.ts';
import { trimText } from '../shared/text.ts';

/** 予約を探す条件と、URLの引数の変換。 */

/** 条件をURLの引数にする。条件がなくても、検索したことが分かるように4つとも付ける。 */
export function toQuery(conditions: SearchConditions): string {
  const { keyword, from, to, status } = conditions;
  return `?${new URLSearchParams({ keyword: trimText(keyword), from, to, status })}`;
}

/** URLの引数から条件を読む。正しくない日付と状態は、指定がないものとして扱う。 */
export function fromQuery(query: string): SearchConditions {
  const params = new URLSearchParams(query);
  const dateOf = (name: string) => {
    const date = params.get(name) ?? '';
    return isDate(date) ? date : '';
  };
  return {
    keyword: trimText(params.get('keyword') ?? ''),
    from: dateOf('from'),
    to: dateOf('to'),
    status: RESERVATION_STATUSES.find((status) => status === params.get('status')) ?? '',
  };
}
