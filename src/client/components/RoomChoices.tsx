import { useId } from 'react';
import type { AvailabilityResponse } from '../../shared/api.ts';
import type { BookingConditions } from '../../shared/booking.ts';
import { addMinutes, formatTimeRange } from '../../shared/datetime.ts';
import { formatPrice, type RoomId, roomOf } from '../../shared/rooms.ts';
import type { ApiResult } from '../api.ts';
import { LoadNotice } from './LoadNotice.tsx';
import styles from './RoomChoices.module.css';

interface RoomChoicesProps {
  /** 検索した条件。正しくなければ null */
  conditions: BookingConditions | null;
  search: ApiResult<AvailabilityResponse>;
  selected: RoomId | null;
  /** 選んでいたのに、候補から外れた部屋 */
  lost: RoomId | null;
  /** 選んでいないことを知らせる文 */
  error: string | undefined;
  onSelect: (room: RoomId) => void;
}

/** 条件に合う部屋の候補。1室を選ぶ。 */
export function RoomChoices(props: RoomChoicesProps) {
  const { conditions, search, selected, lost, error, onSelect } = props;
  const rooms = search.data?.rooms;
  const errorId = useId();
  // 調べている間は、選んだ部屋が候補に残るか分からないので、理由も出さない
  const shownError = rooms && error;
  return (
    <fieldset
      className={styles.rooms}
      tabIndex={-1}
      aria-describedby={shownError ? errorId : undefined}
    >
      <legend>部屋</legend>
      {search.failed && (
        <LoadNotice
          failed
          loading={search.loading}
          stale={rooms !== undefined}
          onRetry={search.reload}
        />
      )}
      {(rooms || !search.failed) && (
        // 要素を残したまま文だけを変え、条件を変えたあとの結果が読み上げられるようにする
        <p role="status" className={styles.status}>
          {!conditions ? (
            '条件を直すと、空いている部屋を表示します。'
          ) : !rooms ? (
            <span className="loading">空いている部屋を探しています…</span>
          ) : (
            <>
              <span>{describeTime(conditions)}</span>
              {rooms.length > 0 ? (
                <>
                  <span>空き {rooms.length} 室</span>
                  {lost && !rooms.some(({ room }) => room === lost) && (
                    <strong>{lost}室は、この条件では選べません</strong>
                  )}
                </>
              ) : (
                <strong>条件に合う空室がありません</strong>
              )}
            </>
          )}
        </p>
      )}
      {rooms?.length === 0 && (
        <>
          <p>次のどれかを変えると、見つかることがあります。</p>
          <ul className={styles.suggestions}>
            <li>利用日を、前後の日にする</li>
            <li>開始時刻を、前後にずらす</li>
            <li>利用時間を、短くする</li>
          </ul>
        </>
      )}
      {rooms?.map(({ room, price }) => (
        <label key={room} className={styles.choice}>
          <input
            type="radio"
            name="room"
            value={room}
            checked={room === selected}
            onChange={() => onSelect(room)}
          />
          <span className={styles.name}>{room}室</span>
          <span className={styles.capacity}>定員{roomOf(room).capacity}名</span>
          <span className={styles.price}>{formatPrice(price)}</span>
        </label>
      ))}
      {shownError && (
        <p id={errorId} className={styles.error}>
          {shownError}
        </p>
      )}
    </fieldset>
  );
}

/** 「1月16日（土）13:00 – 14:30」 */
function describeTime({ date, startTime, durationMinutes }: BookingConditions): string {
  return formatTimeRange({ date, startTime, endTime: addMinutes(startTime, durationMinutes) });
}
