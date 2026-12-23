import type { ReactNode } from 'react';
import type { Reservation } from '../../shared/api.ts';
import detailStyles from '../styles/details.module.css';
import { TimeRangeText } from './TimeRangeText.tsx';

interface ReservationTargetProps {
  reservation: Reservation;
  /** 続けて並べる項目 */
  children?: ReactNode;
}

/** 操作の対象が、どの予約かが分かる項目。 */
export function ReservationTarget({ reservation, children }: ReservationTargetProps) {
  return (
    <dl className={detailStyles.details}>
      <dt>予約番号</dt>
      <dd>{reservation.number}</dd>
      <dt>利用日時</dt>
      <dd>
        <TimeRangeText {...reservation} />
      </dd>
      <dt>部屋</dt>
      <dd>{reservation.room}室</dd>
      <dt>団体名</dt>
      <dd>{reservation.groupName}</dd>
      {children}
    </dl>
  );
}
