import { useLayoutEffect, useRef, useState } from 'react';
import type { ErrorResponse, OperationResponse } from '../shared/api.ts';
import { fetchJson } from './api.ts';
import { isPanelMoving, lockPanel } from './router.tsx';

/** 確定できなかった理由。 */
export type OperationProblem =
  /** ほかの操作が先に反映されていた */
  | { type: 'conflict'; message: string }
  /** 正しくない項目があった */
  | { type: 'invalid_input'; fields: Record<string, string> }
  /** 反映されたかどうかが分からない */
  | { type: 'unknown' }
  /** 調べたところ、反映されていなかった */
  | { type: 'not_applied' };

export interface Operation {
  /** 結果を待っている要求。成功したあとは、画面が閉じるまでそのまま */
  pending: 'submit' | 'check' | null;
  problem: OperationProblem | null;
  /** 確定する。結果が分からないときに、もう一度呼んでもよい */
  submit: (body: object) => void;
  /** 反映されたかを、サーバーに確かめる */
  check: () => void;
  /** 問題の表示を消す */
  dismiss: () => void;
}

/**
 * 登録や変更を確定する。成功したら、その時点の onSuccess を呼ぶ。
 *
 * 1つの画面では、同じ番号を使い続ける。前の要求が遅れて届いても、サーバーが番号で見分けるので、
 * 二重には反映されない。
 */
export function useOperation<T>(path: string, onSuccess: (response: T) => void): Operation {
  const [key] = useState(createKey);
  const [pending, setPending] = useState<Operation['pending']>(null);
  const [problem, setProblem] = useState<OperationProblem | null>(null);
  // 結果を確かめている間にも、入力は変わる
  const latestOnSuccess = useRef(onSuccess);
  useLayoutEffect(() => {
    latestOnSuccess.current = onSuccess;
  });

  const run = async (
    type: 'submit' | 'check',
    work: () => Promise<{ response: T } | { problem: OperationProblem }>,
  ) => {
    // 前の段階に戻っている途中で確定すると、成功したあとに閉じられない
    if (pending || isPanelMoving()) return;
    setPending(type);
    // 結果を確かめている間は、案内を残す
    if (type === 'submit') setProblem(null);
    lockPanel(true);
    const result = await work().catch(() => ({ problem: { type: 'unknown' } as const }));
    lockPanel(false);
    if ('response' in result) {
      latestOnSuccess.current(result.response);
      return;
    }
    setProblem(result.problem);
    setPending(null);
  };

  return {
    pending,
    problem,
    submit: (content) =>
      run('submit', async () => {
        const { ok, body } = await fetchJson(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
          body: JSON.stringify(content),
        });
        return ok ? { response: body as T } : { problem: toProblem(body as ErrorResponse) };
      }),
    check: () =>
      run('check', async () => {
        const { ok, body } = await fetchJson(`/api/operations/${key}`);
        if (!ok) return { problem: { type: 'unknown' } };
        const { response } = body as OperationResponse<T>;
        return response ? { response } : { problem: { type: 'not_applied' } };
      }),
    dismiss: () => setProblem(null),
  };
}

function toProblem({ code, message, fields = {} }: ErrorResponse): OperationProblem {
  if (code === 'conflict' || code === 'not_allowed') return { type: 'conflict', message };
  if (code === 'invalid_input') return { type: 'invalid_input', fields };
  return { type: 'unknown' };
}

/** 確定操作の番号。randomUUID は、HTTPで開いたスマートフォンでは使えない。 */
function createKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
