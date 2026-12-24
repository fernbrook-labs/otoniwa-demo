import { useState } from 'react';
import type { LedgerResponse, Maintenance, MaintenanceResponse } from '../../shared/api.ts';
import { formatTimeRange, isBefore, overlaps } from '../../shared/datetime.ts';
import {
  MAINTENANCE_END_TIMES,
  MAINTENANCE_REASON_LENGTH,
  MAINTENANCE_START_TIMES,
  type MaintenanceDraft,
  type MaintenanceErrors,
  parseMaintenanceInput,
} from '../../shared/maintenance.ts';
import { ROOMS } from '../../shared/rooms.ts';
import { trimText } from '../../shared/text.ts';
import { useApi } from '../api.ts';
import type { ServerClock } from '../clock.ts';
import { showDay } from '../date.ts';
import { toEntries } from '../entries.ts';
import { showNotice } from '../notice.ts';
import { useOperation } from '../operation.ts';
import { advancePanel, completePanel } from '../router.tsx';
import fieldsStyles from '../styles/fields.module.css';
import { DateField } from './DateField.tsx';
import { FieldRow, SelectField, TextField } from './Field.tsx';
import { LoadNotice } from './LoadNotice.tsx';
import { MaintenanceDetails } from './MaintenanceDetails.tsx';
import { OperationForm } from './OperationForm.tsx';
import { Panel } from './Panel.tsx';

interface NewMaintenancePanelProps {
  /** 追加を始めたときに、画面に表示していた日付 */
  date: string;
  /** 入力を終えて、確認しているところか */
  isConfirming?: boolean;
  clock: ServerClock;
}

/** 整備を追加するパネル。 */
export function NewMaintenancePanel(props: NewMaintenancePanelProps) {
  const { date, isConfirming = false, clock } = props;
  return (
    <Panel title={isConfirming ? '整備内容の確認' : '整備を追加'}>
      {clock.now ? (
        <NewMaintenance date={date} isConfirming={isConfirming} now={clock.now} />
      ) : (
        <LoadNotice failed={clock.failed} loading={clock.loading} onRetry={clock.synchronize} />
      )}
    </Panel>
  );
}

interface NewMaintenanceProps {
  date: string;
  isConfirming: boolean;
  now: string;
}

function NewMaintenance({ date, isConfirming, now }: NewMaintenanceProps) {
  const [draft, setDraft] = useState<MaintenanceDraft>({
    room: '',
    date,
    startTime: '',
    endTime: '',
    reason: '',
  });
  const [isChecked, setIsChecked] = useState(false);
  const { input, errors } = parseMaintenanceInput(draft, now);
  const ledger = useApi<LedgerResponse>(`/api/ledger?date=${draft.date}`);
  const overlapError = ledger.data ? findOverlapError(draft, ledger.data) : null;

  const operation = useOperation<MaintenanceResponse>('/api/maintenances', ({ maintenance }) => {
    completePanel(() => {
      showDay('/maintenance', maintenance.date, now.slice(0, 10));
      showNotice({
        title: '整備を追加しました',
        details: [`${maintenance.room}室`, formatTimeRange(maintenance)],
        // 応答が届かないまま入力を直しても、先に届いた内容のほうが反映されている
        ...(!isSameContent(maintenance, draft) && { warning: '入力を直す前の内容です。' }),
      });
    });
  });

  return (
    <OperationForm
      operation={operation}
      isConfirming={isConfirming}
      lead="この内容でよければ、確定してください。"
      label="追加を確定"
      check={() => {
        setIsChecked(true);
        if (!overlapError) return input;
        // ほかの端末で、枠が空いているかもしれない
        ledger.reload();
        return null;
      }}
      onProceed={() => advancePanel({ name: 'new-maintenance', date, isConfirming: true })}
      onSubmit={operation.submit}
      onRefetch={async () => {
        // 読めなければ案内を残し、もう一度押せるようにする
        if (await ledger.reload()) operation.dismiss();
      }}
      fields={(serverErrors, onEdit) => (
        <MaintenanceFields
          draft={draft}
          errors={{
            ...(overlapError && { room: overlapError }),
            ...(isChecked ? errors : pickFilled(errors, draft)),
            ...serverErrors,
          }}
          now={now}
          onChange={(changes) => {
            setDraft({ ...draft, ...changes });
            onEdit();
          }}
        />
      )}
    >
      {(confirmed) => <MaintenanceDetails maintenance={confirmed} />}
    </OperationForm>
  );
}

interface MaintenanceFieldsProps {
  draft: MaintenanceDraft;
  errors: MaintenanceErrors;
  now: string;
  onChange: (changes: Partial<MaintenanceDraft>) => void;
}

function MaintenanceFields({ draft, errors, now, onChange }: MaintenanceFieldsProps) {
  const { room, date, startTime, endTime, reason } = draft;
  return (
    <div className={fieldsStyles.fields} tabIndex={-1}>
      <DateField
        label="日付"
        error={errors.date}
        date={date}
        today={now.slice(0, 10)}
        onChange={(value) => onChange({ date: value })}
      />
      <FieldRow>
        <SelectField
          label="部屋"
          error={errors.room}
          value={room}
          onChange={(value) => onChange({ room: value })}
        >
          {!room && <option value="">選択</option>}
          {ROOMS.map(({ id }) => (
            <option key={id} value={id}>
              {id}室
            </option>
          ))}
        </SelectField>
        <SelectField
          label="開始時刻"
          error={errors.startTime}
          value={startTime}
          onChange={(value) => onChange({ startTime: value })}
        >
          {!startTime && <option value="">選択</option>}
          {MAINTENANCE_START_TIMES.map((time) => (
            <option key={time} disabled={isBefore(date, time, now)}>
              {time}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="終了時刻"
          error={errors.endTime}
          value={endTime}
          onChange={(value) => onChange({ endTime: value })}
        >
          {!endTime && <option value="">選択</option>}
          {MAINTENANCE_END_TIMES.map((time) => (
            <option key={time} disabled={time <= startTime}>
              {time}
            </option>
          ))}
        </SelectField>
      </FieldRow>
      <TextField
        label={`理由（必須・${MAINTENANCE_REASON_LENGTH}文字まで）`}
        error={errors.reason}
        value={reason}
        onChange={(value) => onChange({ reason: value })}
      />
    </div>
  );
}

/** 日付と時刻のうち、入れてある欄の理由。ほかの欄の理由は、確認へ進もうとしたときから出す。 */
function pickFilled(errors: MaintenanceErrors | null, draft: MaintenanceDraft): MaintenanceErrors {
  const names = (['date', 'startTime', 'endTime'] as const).filter((name) => draft[name]);
  return Object.fromEntries(names.map((name) => [name, errors?.[name]]));
}

/** 選んだ部屋と時間が、その日の予約や整備と重なる理由。重ならなければ null。 */
function findOverlapError(draft: MaintenanceDraft, ledger: LedgerResponse): string | null {
  const { room, startTime, endTime } = draft;
  if (!startTime || !endTime) return null;
  const overlapping = toEntries(ledger).filter(
    (entry) => entry.room === room && overlaps(entry, { startTime, endTime }),
  );
  if (overlapping.length === 0) return null;
  const names = overlapping.map((entry) => `${entry.startTime} – ${entry.endTime}の${entry.name}`);
  return `${room}室は、${names.join('、')}と重なります。部屋か時刻を変えてください。`;
}

function isSameContent(maintenance: Maintenance, draft: MaintenanceDraft): boolean {
  const { room, date, startTime, endTime, reason } = maintenance;
  return (
    draft.room === room &&
    draft.date === date &&
    draft.startTime === startTime &&
    draft.endTime === endTime &&
    trimText(draft.reason) === reason
  );
}
