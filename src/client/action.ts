import { useState } from 'react';
import type { Reservation, ReservationDetailResponse, ReservationResponse } from '../shared/api.ts';
import { type Operation, useOperation } from './operation.ts';
import type { ReservationAction } from './router.tsx';

/** 予約の詳細から始める操作の部品に渡すもの。 */
export interface ReservationActionProps {
  /** 操作を始めたときの予約 */
  reservation: Reservation;
  /** 予約を読み直す */
  reload: () => Promise<ReservationDetailResponse | null>;
  /** 入力を終えて、確認しているところか */
  isConfirming: boolean;
  now: string;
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
