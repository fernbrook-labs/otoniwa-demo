import type { SalesResponse, Settlement } from '../../shared/api.ts';
import { PAYMENT_METHOD_NAMES } from '../../shared/payment.ts';
import { formatPrice } from '../../shared/rooms.ts';
import type { ServerClock } from '../clock.ts';
import { DayScreen } from '../components/DayScreen.tsx';
import buttonStyles from '../styles/button.module.css';
import detailStyles from '../styles/details.module.css';
import styles from './SalesScreen.module.css';

/** 売上の画面。1日の合計と、精算の明細を見る。 */
export function SalesScreen({ clock }: { clock: ServerClock }) {
  return (
    <DayScreen<SalesResponse>
      title="売上"
      path="/api/sales"
      clock={clock}
      action={(date) => date && <CsvLink date={date} />}
    >
      {({ settlements, ...totals }) => (
        <div className={styles.content}>
          <Totals {...totals} />
          {settlements.length > 0 ? (
            <SettlementTable settlements={settlements} />
          ) : (
            <p className={styles.empty}>この日の精算はありません</p>
          )}
        </div>
      )}
    </DayScreen>
  );
}

/** CSVを保存するリンク。download がないと、失敗したときに画面がブラウザの案内に替わる。 */
function CsvLink({ date }: { date: string }) {
  return (
    <a
      className={`${buttonStyles.outline} ${styles.csv}`}
      href={`/api/sales/csv?date=${date}`}
      download
    >
      CSVを出力
    </a>
  );
}

function Totals(totals: Omit<SalesResponse, 'settlements'>) {
  return (
    <dl className={`${detailStyles.details} ${styles.totals}`}>
      <dt>精算件数</dt>
      <dd>{totals.settlementCount}件</dd>
      <dt>現金計</dt>
      <dd>{formatPrice(totals.cashTotal)}</dd>
      <dt>カード計</dt>
      <dd>{formatPrice(totals.cardTotal)}</dd>
      <dt>合計</dt>
      <dd>{formatPrice(totals.total)}</dd>
    </dl>
  );
}

function SettlementTable({ settlements }: { settlements: Settlement[] }) {
  return (
    <table className={styles.settlements} aria-label="精算の明細">
      <thead>
        <tr>
          <th scope="col">予約番号</th>
          <th scope="col">精算時刻</th>
          <th scope="col">室</th>
          <th scope="col">支払方法</th>
          <th scope="col">金額</th>
        </tr>
      </thead>
      <tbody>
        {settlements.map(({ number, settledAt, room, paymentMethod, amount }) => (
          <tr key={number}>
            <td>{number}</td>
            {/* 並び順が秒まで含めて決まるので、CSVと同じく秒まで出す */}
            <td>{settledAt.slice(11, 19)}</td>
            <td>{room}</td>
            <td>{PAYMENT_METHOD_NAMES[paymentMethod]}</td>
            <td>{formatPrice(amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
