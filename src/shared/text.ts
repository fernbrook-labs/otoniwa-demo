/** 自由に入力する文の決まり。画面とサーバーの両方で使う。 */

/** 前後の空白と改行を除く。全角の空白も除く。 */
export function trimText(text: string): string {
  // trim() は、改行の1つの U+0085 を除かない
  const isVisible = (character: string) => !/[\s\u0085]/.test(character);
  const characters = [...text];
  const start = characters.findIndex(isVisible);
  if (start < 0) return '';
  return characters.slice(start, characters.findLastIndex(isVisible) + 1).join('');
}

/** 文字数。絵文字も1文字と数えるように、Unicodeのコードポイントで数える。 */
export function lengthOf(text: string): number {
  return [...text].length;
}

export function hasLineBreak(text: string): boolean {
  return /[\n\v\f\r\u0085\u2028\u2029]/.test(text);
}

interface TextRule {
  /** 理由の文に使う、欄の名前 */
  name: string;
  /** 文字数の上限 */
  limit: number;
  isRequired?: boolean;
  isSingleLine?: boolean;
}

/** 入力した文が正しくない理由。正しければ null。text には、前後の空白を除いたものを渡す。 */
export function checkText(text: string, rule: TextRule): string | null {
  const { name, limit, isRequired, isSingleLine } = rule;
  if (isRequired && !text) return `${name}を入力してください。`;
  if (isSingleLine && hasLineBreak(text)) return `${name}には、改行を入れられません。`;
  if (lengthOf(text) > limit) {
    return `${name}は${limit}文字までです。いまは${lengthOf(text)}文字あります。`;
  }
  return null;
}
