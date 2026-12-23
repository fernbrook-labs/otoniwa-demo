import { useEffect, useState } from 'react';
import type { ClockResponse } from '../shared/api.ts';
import { toDateTime } from '../shared/datetime.ts';
import { useApi } from './api.ts';

const MINUTE = 60_000;
const RETRY_DELAY = 5_000;
const SYNCHRONIZE_INTERVAL = 10 * MINUTE;

export interface ServerClock {
  /** サーバーの現在日時。分が変わるたびに更新する。取得できるまでは null */
  now: string | null;
  failed: boolean;
  loading: boolean;
  /** サーバーの時計に合わせ直す */
  synchronize(): void;
}

/**
 * サーバーの時計。取得に失敗したら、5秒後に取り直す。
 *
 * 端末の時計は、サーバーに尋ねてからの経過時間を測るためだけに使う。
 * 端末の日時やタイムゾーンがずれていても、表示は変わらない。
 * 開いている間に端末の日時が直されるとずれるので、10分ごとに合わせ直す。
 */
export function useServerClock(): ServerClock {
  const { data, failed, loading, reload } = useApi<ClockResponse>('/api/clock');
  const [now, setNow] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    if (data.fixed) {
      setNow(data.now);
      return;
    }
    const offset = Date.parse(data.now) - Date.now();
    let timer: number;
    const update = () => {
      const time = Date.now() + offset;
      setNow(toDateTime(time));
      timer = window.setTimeout(update, MINUTE - (time % MINUTE));
    };
    update();
    return () => window.clearTimeout(timer);
  }, [data]);

  useEffect(() => {
    if (!failed || loading) return;
    const timer = window.setTimeout(reload, RETRY_DELAY);
    return () => window.clearTimeout(timer);
  }, [failed, loading, reload]);

  useEffect(() => {
    const timer = window.setInterval(reload, SYNCHRONIZE_INTERVAL);
    return () => window.clearInterval(timer);
  }, [reload]);

  return { now, failed, loading, synchronize: reload };
}
