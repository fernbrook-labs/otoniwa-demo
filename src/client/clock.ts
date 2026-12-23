import { useEffect, useState } from 'react';
import type { ClockResponse } from '../shared/api.ts';
import { toDateTime } from '../shared/datetime.ts';

const MINUTE = 60_000;
const RETRY_DELAY = 5_000;

/**
 * サーバーの現在日時。分が変わるたびに更新する。取得できるまでは null。
 *
 * 端末の時計は、サーバーに尋ねてからの経過時間を測るためだけに使う。
 * 端末の日時やタイムゾーンがずれていても、表示は変わらない。
 */
export function useServerNow(): string | null {
  const [now, setNow] = useState<string | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    const controller = new AbortController();

    const synchronize = async () => {
      try {
        const response = await fetch('/api/clock', { signal: controller.signal });
        if (!response.ok) throw new Error(`時刻を取得できません: ${response.status}`);
        const clock = (await response.json()) as ClockResponse;
        if (controller.signal.aborted) return;
        if (clock.fixed) setNow(clock.now);
        else run(Date.parse(clock.now) - Date.now());
      } catch {
        if (!controller.signal.aborted) timer = window.setTimeout(synchronize, RETRY_DELAY);
      }
    };

    const run = (offset: number) => {
      const time = Date.now() + offset;
      setNow(toDateTime(time));
      timer = window.setTimeout(run, MINUTE - (time % MINUTE), offset);
    };

    synchronize();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, []);

  return now;
}
