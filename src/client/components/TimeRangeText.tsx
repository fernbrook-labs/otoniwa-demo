import { formatDate, type TimeRange } from '../../shared/datetime.ts';
import detailStyles from '../styles/details.module.css';

/** 「2027年1月16日（土）13:00 – 15:00」。1行に入らなければ、日付と時刻の間で折り返す。 */
export function TimeRangeText({ date, startTime, endTime }: TimeRange) {
  return (
    <>
      <span className={detailStyles.unbroken}>{formatDate(date)}</span>
      <span className={detailStyles.unbroken}>
        {startTime} – {endTime}
      </span>
    </>
  );
}
