import type { LedgerResponse } from '../../shared/api.ts';
import { CLOSING_TIME, OPENING_TIME, SLOT_MINUTES } from '../../shared/hours.ts';
import { useApi } from '../api.ts';
import type { ServerClock } from '../clock.ts';
import { AddReservationButton } from '../components/AddReservationButton.tsx';
import { DateBar } from '../components/DateBar.tsx';
import { EntryList } from '../components/EntryList.tsx';
import { LoadNotice } from '../components/LoadNotice.tsx';
import { Timetable } from '../components/Timetable.tsx';
import { useSelectedDate } from '../date.ts';
import { toEntries } from '../entries.ts';
import { useIsWide } from '../media.ts';
import { STATUS_NAMES } from '../status.ts';
import statusStyles from '../styles/status.module.css';
import styles from './LedgerScreen.module.css';

export function LedgerScreen({ clock }: { clock: ServerClock }) {
  const { date, today, select } = useSelectedDate(clock);
  const ledger = useApi<LedgerResponse>(date && `/api/ledger?date=${date}`);
  const { data } = ledger;

  return (
    <>
      <h1 className="visually-hidden">予約台帳</h1>
      <DateBar date={date} today={today} onSelect={select}>
        <AddReservationButton id="add-reservation" date={date} />
      </DateBar>
      <div className={styles.content}>
        {(!data || ledger.failed) && (
          <LoadNotice
            failed={date ? ledger.failed : clock.failed}
            loading={date ? ledger.loading : clock.loading}
            stale={data !== undefined}
            onRetry={date ? ledger.reload : clock.synchronize}
          />
        )}
        {data && <Ledger ledger={data} now={clock.now} />}
      </div>
    </>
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
        <EntryList entries={entries} />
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
