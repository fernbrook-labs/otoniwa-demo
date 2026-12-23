import { minutesBetween, timesFrom } from '../../shared/datetime.ts';
import { CLOSING_TIME, OPENING_TIME, SLOT_MINUTES } from '../../shared/hours.ts';
import { ROOMS, type Room } from '../../shared/rooms.ts';
import type { Entry } from '../entries.ts';
import { STATUS_NAMES } from '../status.ts';
import statusStyles from '../styles/status.module.css';
import { EntryButton } from './EntryButton.tsx';
import styles from './Timetable.module.css';

/** PCの台帳。横に時間、縦に4室を並べる。 */
export function Timetable({ entries }: { entries: Entry[] }) {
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
          entries={entries.filter((entry) => entry.room === room.id)}
        />
      ))}
    </div>
  );
}

function RoomRow({ room, entries }: { room: Room; entries: Entry[] }) {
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
            <li key={entry.key} className={styles.slot} style={{ gridColumn: columnsOf(entry) }}>
              <EntryButton entry={entry} className={styles.entry}>
                <SlotFace entry={entry} />
              </EntryButton>
            </li>
          ))}
        </ul>
      )}
    </div>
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

/** 30分を1列として、枠を置く列を決める。 */
function columnsOf({ startTime, endTime }: Entry): string {
  const start = minutesBetween(OPENING_TIME, startTime) / SLOT_MINUTES + 1;
  return `${start} / span ${minutesBetween(startTime, endTime) / SLOT_MINUTES}`;
}
