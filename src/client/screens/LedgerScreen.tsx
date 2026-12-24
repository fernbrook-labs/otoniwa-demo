import type { LedgerResponse } from '../../shared/api.ts';
import { CLOSING_TIME, OPENING_TIME, SLOT_MINUTES } from '../../shared/hours.ts';
import type { ServerClock } from '../clock.ts';
import { AddButton } from '../components/AddButton.tsx';
import { DayScreen } from '../components/DayScreen.tsx';
import { EntryList } from '../components/EntryList.tsx';
import { Timetable } from '../components/Timetable.tsx';
import { toEntries } from '../entries.ts';
import { useIsWide } from '../media.ts';
import { STATUS_NAMES } from '../status.ts';
import statusStyles from '../styles/status.module.css';
import styles from './LedgerScreen.module.css';

export function LedgerScreen({ clock }: { clock: ServerClock }) {
  return (
    <DayScreen<LedgerResponse>
      title="予約台帳"
      path="/api/ledger"
      clock={clock}
      action={(date) => <AddReservationButton id="add-reservation" date={date} />}
      className={styles.content}
    >
      {(ledger) => <Ledger ledger={ledger} now={clock.now} />}
    </DayScreen>
  );
}

function AddReservationButton({ id, date }: { id: string; date: string | null }) {
  return (
    <AddButton id={id} panel={date ? { name: 'new-reservation', date } : null}>
      予約を追加
    </AddButton>
  );
}

function Ledger({ ledger, now }: { ledger: LedgerResponse; now: string | null }) {
  const isWide = useIsWide();
  const entries = toEntries(ledger);

  return (
    <>
      <div className={styles.summary}>
        <p className={styles.counts}>
          予約 {ledger.reservationCount} 件<span>　／　</span>利用中 {ledger.roomsInUse} 室
        </p>
        {isWide && <Legend />}
      </div>
      {isWide ? (
        <>
          <Timetable date={ledger.date} entries={entries} now={now} />
          <div className={styles.guide}>
            <p>空き枠を選んで予約を追加　／　予約を選んで詳細を表示</p>
            <p className={styles.hours}>
              営業時間　{OPENING_TIME} – {CLOSING_TIME}　・　{SLOT_MINUTES}分単位
            </p>
          </div>
        </>
      ) : entries.length > 0 ? (
        <EntryList label="予約と整備" entries={entries} />
      ) : (
        <div className={styles.empty}>
          <p>この日の予約・整備はありません</p>
          <AddReservationButton id="add-reservation-empty" date={ledger.date} />
        </div>
      )}
    </>
  );
}

const LEGEND = ['reserved', 'in_use', 'settled', 'maintenance'] as const;

function Legend() {
  return (
    <ul className={styles.legend} aria-label="凡例">
      {LEGEND.map((status) => (
        <li key={status} className={statusStyles[status]}>
          {STATUS_NAMES[status]}
        </li>
      ))}
    </ul>
  );
}
