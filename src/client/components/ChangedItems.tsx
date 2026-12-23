import type { ReservationChanges, ReservationContent } from '../../shared/api.ts';
import { formatMonthDay } from '../../shared/datetime.ts';
import detailStyles from '../styles/details.module.css';
import styles from './ChangedItems.module.css';

interface Item {
  name: string;
  /** どれかが変わっていれば、この項目を出す */
  keys: (keyof ReservationContent)[];
  describe: (content: ReservationContent) => string;
}

const ITEMS: Item[] = [
  {
    name: '利用日時',
    keys: ['date', 'startTime', 'endTime'],
    describe: ({ date, startTime, endTime }) => `${formatMonthDay(date)}${startTime} – ${endTime}`,
  },
  { name: '部屋', keys: ['room'], describe: ({ room }) => `${room}室` },
  { name: '人数', keys: ['people'], describe: ({ people }) => `${people}人` },
  { name: '団体名', keys: ['groupName'], describe: ({ groupName }) => groupName },
  { name: 'メモ', keys: ['memo'], describe: ({ memo }) => memo || 'なし' },
];

/** 変わった項目を「A室 → B室」の形で並べる。<dl> の中に置く。料金は入れない。 */
export function ChangedItems({ before, after }: ReservationChanges) {
  return ITEMS.filter(({ keys }) => keys.some((key) => before[key] !== after[key])).map(
    ({ name, describe }) => (
      <ChangedItem key={name} name={name} before={describe(before)} after={describe(after)} />
    ),
  );
}

interface ChangedItemProps {
  name: string;
  before: string;
  after: string;
}

/** 変わった1項目。1行に入らなければ、変更後を次の行に送る。 */
export function ChangedItem({ name, before, after }: ChangedItemProps) {
  return (
    <>
      <dt>{name}</dt>
      <dd className={`${styles.change} ${detailStyles.multiline}`}>
        <span>{before}</span>
        <span className={styles.after}>
          <span>→</span>
          <span>{after}</span>
        </span>
      </dd>
    </>
  );
}
