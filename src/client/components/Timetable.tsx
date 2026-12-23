import { START_TIMES } from '../../shared/booking.ts';
import { isBefore, minutesBetween, timesFrom } from '../../shared/datetime.ts';
import { CLOSING_TIME, OPENING_TIME, SLOT_MINUTES } from '../../shared/hours.ts';
import { ROOMS, type Room, type RoomId } from '../../shared/rooms.ts';
import type { Entry } from '../entries.ts';
import { useFocusFallback } from '../focus.ts';
import { openPanel } from '../router.tsx';
import { STATUS_NAMES } from '../status.ts';
import statusStyles from '../styles/status.module.css';
import { EntryButton } from './EntryButton.tsx';
import styles from './Timetable.module.css';

interface TimetableProps {
  date: string;
  entries: Entry[];
  /** サーバーの現在日時。取得できるまでは null */
  now: string | null;
}

/** PCの台帳。横に時間、縦に4室を並べる。 */
export function Timetable({ date, entries, now }: TimetableProps) {
  // 予約を始められる時刻。時計を取得するまでは、どこも押せない
  const startTimes = now ? START_TIMES.filter((time) => !isBefore(date, time, now)) : [];
  return (
    <div className={styles.timetable}>
      <p className={styles.corner}>スタジオ</p>
      <ol className={styles.hours} aria-label="時間軸">
        {timesFrom(OPENING_TIME, CLOSING_TIME, 60).map((time) => (
          <li key={time}>{time}</li>
        ))}
      </ol>
      {ROOMS.map((room) => (
        <RoomRow
          key={room.id}
          room={room}
          date={date}
          entries={entries.filter((entry) => entry.room === room.id)}
          startTimes={startTimes}
        />
      ))}
    </div>
  );
}

interface RoomRowProps {
  room: Room;
  date: string;
  entries: Entry[];
  startTimes: string[];
}

function RoomRow({ room, date, entries, startTimes }: RoomRowProps) {
  const isFree = (time: string) =>
    !entries.some(({ startTime, endTime }) => startTime <= time && time < endTime);

  return (
    <div className={styles.row}>
      <div className={styles.room}>
        <h3 aria-label={`${room.id}室`}>{room.id}</h3>
        <p className={styles.capacity}>{room.capacity}名まで</p>
        <p className={styles.price}>¥{room.pricePer30Minutes.toLocaleString('ja-JP')} / 30分</p>
      </div>
      {entries.length > 0 && (
        <ul className={styles.track} aria-label={`${room.id}室の予約と整備`}>
          {entries.map((entry) => (
            <li
              key={entry.key}
              className={styles.slot}
              style={{ gridColumn: columnsOfEntry(entry) }}
            >
              <EntryButton entry={entry} className={styles.entry}>
                <SlotFace entry={entry} />
              </EntryButton>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.track}>
        {startTimes.filter(isFree).map((time) => (
          <FreeSlot key={time} room={room.id} date={date} time={time} />
        ))}
      </div>
    </div>
  );
}

interface FreeSlotProps {
  room: RoomId;
  date: string;
  time: string;
}

/**
 * 空きマス。押すと、その日付、室、開始時刻で予約を追加する。
 *
 * 1日に60個まで並ぶので、Tabキーでは止めない。キーボードでは「予約を追加」から選べる。
 */
function FreeSlot({ room, date, time }: FreeSlotProps) {
  // ここから開いて予約すると、閉じて戻ったあとに、このマスがなくなる
  const ref = useFocusFallback<HTMLButtonElement>();
  return (
    <button
      ref={ref}
      type="button"
      id={`${room}-${time}`}
      className={styles.free}
      style={{ gridColumn: columnsOf(time, SLOT_MINUTES) }}
      tabIndex={-1}
      aria-haspopup="dialog"
      aria-label={`${room}室 ${time}から予約`}
      onClick={(event) =>
        openPanel(event.currentTarget, { name: 'new-reservation', date, room, startTime: time })
      }
    />
  );
}

function SlotFace({ entry }: { entry: Entry }) {
  return (
    <span className={`${styles.face} ${statusStyles[entry.status]}`}>
      <span className={styles.time}>
        {entry.startTime}
        <span className={styles.end}> – {entry.endTime}</span>
      </span>
      <span className={styles.name}>{entry.name}</span>
      <span className={styles.status}>{STATUS_NAMES[entry.status]}</span>
    </span>
  );
}

function columnsOfEntry({ startTime, endTime }: Entry): string {
  return columnsOf(startTime, minutesBetween(startTime, endTime));
}

/** 30分を1列として、枠を置く列を決める。 */
function columnsOf(startTime: string, minutes: number): string {
  const start = minutesBetween(OPENING_TIME, startTime) / SLOT_MINUTES + 1;
  return `${start} / span ${minutes / SLOT_MINUTES}`;
}
