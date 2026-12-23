import { useCallback, useEffect, useRef, useState } from 'react';

const TIMEOUT = 10_000;

/** サーバーに要求し、JSONの応答を読む。10秒以内に読み終わらなければ、例外を投げる。 */
export async function fetchJson(
  path: string,
  { signal, ...init }: RequestInit = {},
): Promise<{ ok: boolean; body: unknown }> {
  // AbortSignal.any は、対象にしている古いブラウザで使えない
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  const timer = window.setTimeout(abort, TIMEOUT);
  try {
    const response = await fetch(path, { ...init, signal: controller.signal });
    return { ok: response.ok, body: await response.json() };
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

async function getJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const { ok, body } = await fetchJson(path, { signal });
  if (!ok) throw new Error(`読み込めません: ${path}`);
  return body as T;
}

interface ApiState<T> {
  /** 読み込んだ内容。まだなければ undefined */
  data?: T;
  /** 最後に終わった読み込みが失敗だったか */
  failed: boolean;
  loading: boolean;
}

export interface ApiResult<T> extends ApiState<T> {
  /** 読み直す。読めたら内容を、失敗したか、途中で次の読み込みが始まったら null を返す */
  reload: () => Promise<T | null>;
}

const INITIAL: ApiState<never> = { failed: false, loading: true };

const loaders = new Set<() => void>();

/** 画面に出している内容を、すべて読み直す。 */
export function refresh(): void {
  for (const load of loaders) load();
}

/**
 * 画面に出す内容を、サーバーから読む。path が null の間は待つ。
 *
 * path が変わると、前の内容を捨てて読み込む。reload で読み直す間は、前の内容を残す。
 * ほかのタブやウィンドウから戻ってきたときも、最新の内容に読み直す。
 */
export function useApi<T>(path: string | null): ApiResult<T> {
  const [state, setState] = useState<ApiState<T> & { path: string | null }>({ ...INITIAL, path });
  const request = useRef<AbortController>(null);

  const load = useCallback(async () => {
    request.current?.abort();
    if (path === null) return null;
    const controller = new AbortController();
    request.current = controller;
    setState((previous) => ({
      ...(previous.path === path ? previous : INITIAL),
      path,
      loading: true,
    }));
    const data = await getJson<T>(path, controller.signal).catch(() => null);
    if (controller.signal.aborted) return null;
    if (data) setState({ path, data, failed: false, loading: false });
    else setState((previous) => ({ ...previous, failed: true, loading: false }));
    return data;
  }, [path]);

  useEffect(() => {
    load();
    loaders.add(load);
    return () => {
      loaders.delete(load);
      request.current?.abort();
    };
  }, [load]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    // 一部だけが隠れていたウィンドウに戻ったときは、visibilitychange が起きない
    window.addEventListener('focus', load);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', load);
    };
  }, [load]);

  // path が変わった直後の描画で、前の内容を見せない
  const { data, failed, loading } = state.path === path ? state : INITIAL;
  return { data, failed, loading, reload: load };
}
