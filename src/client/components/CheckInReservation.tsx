import { formatTimeRange } from '../../shared/datetime.ts';
import { type ReservationActionProps, useReservationOperation } from '../action.ts';
import { showNotice } from '../notice.ts';
import { completePanel } from '../router.tsx';
import { Confirmation } from './Confirmation.tsx';
import { ReservationTarget } from './ReservationTarget.tsx';

/** 予約の入室。対象の予約を確かめて確定する。 */
export function CheckInReservation(props: ReservationActionProps) {
  const operation = useReservationOperation('check-in', props, (checkedIn) => {
    completePanel(() =>
      showNotice({
        title: `${checkedIn.number}を入室にしました`,
        details: [`${checkedIn.room}室`, formatTimeRange(checkedIn)],
      }),
    );
  });

  return (
    <Confirmation
      lead="入室を確定すると、元に戻せません。"
      label="入室を確定"
      operation={operation}
      onSubmit={() => operation.submit({})}
    >
      <ReservationTarget reservation={operation.current} />
    </Confirmation>
  );
}
