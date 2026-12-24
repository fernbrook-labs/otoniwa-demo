import { useEffect, useRef, useState } from 'react';
import type {
  PaymentMethod,
  Reservation,
  ReservationDetailResponse,
  ReservationResponse,
} from '../shared/api.ts';
import { focusTop } from './focus.ts';
import { type Operation, useOperation } from './operation.ts';
import type { ReservationAction } from './router.tsx';

/**
 * 詳細から始めた操作をやめて戻ったら、続きから操作できるようにする。結果が分からなかった操作が
 * 反映されていれば見えるように、内容も取り直す。
 *
 * buttonId には、いまの操作を始めたボタンの id を渡す。詳細を表示している間は null にする。
 */
export function useReturnToDetail(buttonId: string | null, reload: () => void): void {
  const previousId = useRef(buttonId);
  useEffect(() => {
    if (previousId.current && !buttonId) {
      const button = document.getElementById(previousId.current);
      if (button) button.focus();
      else focusTop();
      reload();
    }
    previousId.current = buttonId;
  }, [buttonId, reload]);
}

/** 予約の詳細から始める操作の部品に渡すもの。 */
export interface ReservationActionProps {
  /** 操作を始めたときの予約 */
  reservation: Reservation;
  /** 予約を読み直す */
  reload: () => Promise<ReservationDetailResponse | null>;
  /** 入力を終えて、確認しているところか */
  isConfirming: boolean;
  now: string;
  /** 精算で選んだ支払方法。詳細に戻っても、パネルを閉じるまでは残す */
  paymentMethod: PaymentMethod | null;
  onSelectPaymentMethod: (method: PaymentMethod) => void;
}

interface ReservationOperation extends Operation {
  /** 操作する予約の、画面に出している内容 */
  current: Reservation;
  /** 競合したあとに、予約を読み直す */
  refetch: () => Promise<void>;
}

/** 予約の詳細から始める操作を確定する。成功したら、更新のあとと前の予約を渡して onSuccess を呼ぶ。 */
export function useReservationOperation(
  action: ReservationAction,
  { reservation, reload }: ReservationActionProps,
  onSuccess: (updated: Reservation, before: Reservation) => void,
): ReservationOperation {
  // 後ろで詳細が取り直されても、競合して再取得するまでは替えない。替えると、ほかの端末の変更に
  // 気づかずに上書きしてしまう
  const [current, setCurrent] = useState(reservation);
  const operation = useOperation<ReservationResponse>(
    `/api/reservations/${current.number}/${action}`,
    ({ reservation: updated }) => onSuccess(updated, current),
  );
  return {
    ...operation,
    current,
    submit: (content) => operation.submit({ ...content, expectedVersion: current.version }),
    refetch: async () => {
      const latest = await reload();
      // 読めなければ案内を残し、もう一度押せるようにする
      if (!latest) return;
      setCurrent(latest.reservation);
      operation.dismiss();
    },
  };
}
