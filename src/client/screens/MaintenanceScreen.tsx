import type { MaintenanceListResponse } from '../../shared/api.ts';
import type { ServerClock } from '../clock.ts';
import { AddButton } from '../components/AddButton.tsx';
import { DayScreen } from '../components/DayScreen.tsx';
import { EntryList } from '../components/EntryList.tsx';
import { toEntries } from '../entries.ts';
import styles from './MaintenanceScreen.module.css';

/** 整備枠の画面。日ごとの一覧から、追加と解除を始める。 */
export function MaintenanceScreen({ clock }: { clock: ServerClock }) {
  return (
    <DayScreen<MaintenanceListResponse>
      title="整備枠"
      path="/api/maintenances"
      clock={clock}
      action={(date) => (
        <AddButton id="add-maintenance" panel={date ? { name: 'new-maintenance', date } : null}>
          整備を追加
        </AddButton>
      )}
      className={styles.content}
    >
      {({ maintenances }) =>
        maintenances.length > 0 ? (
          <EntryList label="整備" entries={toEntries({ reservations: [], maintenances })} />
        ) : (
          <p className={styles.empty}>この日の整備はありません</p>
        )
      }
    </DayScreen>
  );
}
