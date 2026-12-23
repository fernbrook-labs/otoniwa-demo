import { useState } from 'react';
import type { Maintenance, MaintenanceResponse } from '../../shared/api.ts';
import { formatTimeRange } from '../../shared/datetime.ts';
import { checkReleasable } from '../../shared/maintenance.ts';
import { useReturnToDetail } from '../action.ts';
import { type ApiResult, useApi } from '../api.ts';
import type { ServerClock } from '../clock.ts';
import { showNotice } from '../notice.ts';
import { useOperation } from '../operation.ts';
import { completePanel } from '../router.tsx';
import { AdvanceButton } from './AdvanceButton.tsx';
import { Confirmation } from './Confirmation.tsx';
import { LoadNotice } from './LoadNotice.tsx';
import { MaintenanceDetails } from './MaintenanceDetails.tsx';
import styles from './MaintenancePanel.module.css';
import { Panel } from './Panel.tsx';

const RELEASE_ID = 'action-release';

interface MaintenancePanelProps {
  id: number;
  /** 解除の確認をしているところか */
  isConfirming?: boolean;
  clock: ServerClock;
}

/** 整備の詳細と、そこから始める解除。 */
export function MaintenancePanel({ id, isConfirming = false, clock }: MaintenancePanelProps) {
  const detail = useApi<MaintenanceResponse>(`/api/maintenances/${id}`);
  const { data, reload } = detail;
  useReturnToDetail(isConfirming ? RELEASE_ID : null, reload);

  return (
    <Panel title={isConfirming ? '解除の確認' : '整備の詳細'}>
      {isConfirming && data ? (
        <ReleaseMaintenance maintenance={data.maintenance} />
      ) : (
        <Detail {...detail} now={clock.now} />
      )}
    </Panel>
  );
}

type DetailProps = ApiResult<MaintenanceResponse> & { now: string | null };

function Detail({ data, failed, loading, reload, now }: DetailProps) {
  return (
    <>
      {(!data || failed) && (
        <LoadNotice failed={failed} loading={loading} stale={data !== undefined} onRetry={reload} />
      )}
      {data && (
        <>
          <MaintenanceDetails maintenance={data.maintenance} />
          {now && <ReleaseAction maintenance={data.maintenance} now={now} />}
        </>
      )}
    </>
  );
}

/** 解除を始めるボタン。解除できなければ、その理由。 */
function ReleaseAction({ maintenance, now }: { maintenance: Maintenance; now: string }) {
  const reason = checkReleasable(maintenance, now);
  return (
    <div className={styles.action}>
      {reason ?? (
        <AdvanceButton
          id={RELEASE_ID}
          to={{ name: 'maintenance', id: maintenance.id, isConfirming: true }}
        >
          解除
        </AdvanceButton>
      )}
    </div>
  );
}

/** 整備の解除。対象の整備を確かめて確定する。 */
function ReleaseMaintenance({ maintenance }: { maintenance: Maintenance }) {
  // 後ろで詳細が取り直されても、確かめ始めた内容のまま確定する
  const [current] = useState(maintenance);
  const operation = useOperation<MaintenanceResponse>(
    `/api/maintenances/${current.id}/release`,
    ({ maintenance: released }) => {
      completePanel(() =>
        showNotice({
          title: '整備を解除しました',
          details: [`${released.room}室`, formatTimeRange(released)],
        }),
      );
    },
  );
  return (
    <Confirmation
      lead="解除すると、この時間に予約を受け付けられます。"
      label="解除を確定"
      operation={operation}
      onSubmit={() => operation.submit({ expectedVersion: current.version })}
    >
      <MaintenanceDetails maintenance={current} />
    </Confirmation>
  );
}
