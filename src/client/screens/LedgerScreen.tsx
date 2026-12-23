import type { LedgerResponse } from '../../shared/api.ts';
import { formatDate } from '../../shared/datetime.ts';
import { CLOSING_TIME, OPENING_TIME, SLOT_MINUTES } from '../../shared/hours.ts';
import { useApi } from '../api.ts';
import type { ServerClock } from '../clock.ts';
import { AddReservationButton } from '../components/AddReservationButton.tsx';
import { EntryList } from '../components/EntryList.tsx';
import { LoadNotice } from '../components/LoadNotice.tsx';
import { Timetable } from '../components/Timetable.tsx';
import { toEntries } from '../entries.ts';
import { useIsWide } from '../media.ts';
import { STATUS_NAMES } from '../status.ts';
import statusStyles from '../styles/status.module.css';
import styles from './LedgerScreen.module.css';

export function LedgerScreen({ clock }: { clock: ServerClock }) {
  const today = clock.now?.slice(0, 10) ?? null;
  const ledger = useApi<LedgerResponse>(today && `/api/ledger?date=${today}`);

  return (
    <>
      <h1 className="visually-hidden">予約台帳</h1>
      <div className={styles.dateRow}>
        {today && <h2>{formatDate(today)}</h2>}
        <div className={styles.add}>
          <AddReservationButton />
        </div>
      </div>
      {ledger.data ? (
        <Ledger ledger={ledger.data} />
      ) : (
        <LoadNotice
          failed={today ? ledger.failed : clock.failed}
          loading={today ? ledger.loading : clock.loading}
          onRetry={today ? ledger.reload : clock.synchronize}
        />
      )}
    </>
  );
}

function Ledger({ ledger }: { ledger: LedgerResponse }) {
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
          <Timetable entries={entries} />
          <div className={styles.guide}>
            <p>空き枠を選んで予約を追加　／　予約を選んで詳細を表示</p>
            <p className={styles.hours}>
              営業時間　{OPENING_TIME} – {CLOSING_TIME}　・　{SLOT_MINUTES}分単位
            </p>
          </div>
        </>
      ) : entries.length > 0 ? (
        <EntryList entries={entries} />
      ) : (
        <div className={styles.empty}>
          <p>この日の予約・整備はありません</p>
          <AddReservationButton />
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
