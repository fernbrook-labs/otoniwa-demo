import { describe, expect, test } from 'vitest';
import { checkText, hasLineBreak, lengthOf, trimText } from '../src/shared/text.ts';

test.each([
  ['夜風', '夜風'],
  [' \t夜 風　', '夜 風'],
  ['\r\n夜風\u2028\u0085', '夜風'],
  ['　　', ''],
  ['', ''],
  ['🎸', '🎸'],
])('%j の前後の空白を除くと %j', (text, expected) => {
  expect(trimText(text)).toBe(expected);
});

test('空白が長く続いても、すぐに終わる', () => {
  const text = `夜${' '.repeat(500_000)}風`;
  const start = performance.now();
  expect(trimText(text)).toBe(text);
  expect(performance.now() - start).toBeLessThan(2_000);
});

test('文字数は、コードポイントで数える', () => {
  expect(lengthOf('夜風')).toBe(2);
  expect(lengthOf('🎸'.repeat(40))).toBe(40);
  expect(lengthOf('')).toBe(0);
});

test.each(['\n', '\r', '\r\n', '\v', '\f', '\u0085', '\u2028', '\u2029'])(
  '%j は改行とみなす',
  (character) => {
    expect(hasLineBreak(`夜${character}風`)).toBe(true);
  },
);

test('空白やタブは、改行とみなさない', () => {
  expect(hasLineBreak('夜　風 と\t海')).toBe(false);
});

describe('入力した文を確かめる', () => {
  test.each(['', '夜', '夜\n風', '🎸🎸🎸'])('決まりが文字数だけなら、%j は正しい', (text) => {
    expect(checkText(text, { name: '理由', limit: 3 })).toBeNull();
  });

  test.each([
    ['', '理由を入力してください。'],
    ['夜\n風', '理由には、改行を入れられません。'],
    ['夜風と海', '理由は3文字までです。いまは4文字あります。'],
  ])('%j の理由の文は「%s」', (text, message) => {
    const rule = { name: '理由', limit: 3, isRequired: true, isSingleLine: true };
    expect(checkText(text, rule)).toBe(message);
  });
});
