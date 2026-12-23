import type { Entry } from '../entries.ts';
import { STATUS_NAMES } from '../status.ts';
import statusStyles from '../styles/status.module.css';
import { EntryButton } from './EntryButton.tsx';
import styles from './EntryList.module.css';

/** スマートフォンの台帳。予約と整備を、開始時刻の順に縦に並べる。 */
export function EntryList({ entries }: { entries: Entry[] }) {
  return (
    <ol className={styles.list} aria-label="予約と整備">
      {entries.map((entry) => (
        <li key={entry.key}>
          <EntryButton entry={entry} className={`${styles.item} ${statusStyles[entry.status]}`}>
            <span className={styles.time}>
              <span className={styles.start}>{entry.startTime}</span>
              <span className={styles.end}>〜 {entry.endTime}</span>
            </span>
            <span className={styles.name}>{`${entry.room}室　${entry.name}`}</span>
            <span className={styles.status}>{STATUS_NAMES[entry.status]}</span>
          </EntryButton>
        </li>
      ))}
    </ol>
  );
}
