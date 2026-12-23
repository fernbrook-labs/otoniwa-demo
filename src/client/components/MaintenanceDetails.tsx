import type { MaintenanceInput } from '../../shared/maintenance.ts';
import detailStyles from '../styles/details.module.css';
import { TimeRangeText } from './TimeRangeText.tsx';

/** 整備の部屋、日時、理由。詳細と、確認の画面で使う。 */
export function MaintenanceDetails({ maintenance }: { maintenance: MaintenanceInput }) {
  return (
    <dl className={detailStyles.details}>
      <dt>部屋</dt>
      <dd>{maintenance.room}室</dd>
      <dt>日時</dt>
      <dd>
        <TimeRangeText {...maintenance} />
      </dd>
      <dt>理由</dt>
      <dd className={detailStyles.multiline}>{maintenance.reason}</dd>
    </dl>
  );
}
