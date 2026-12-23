import { formatDate, formatMonthDay, formatYear } from '../../shared/datetime.ts';
import { Calendar, useCalendar } from './Calendar.tsx';
import { Field } from './Field.tsx';

interface DateFieldProps {
  label: string;
  error: string | undefined;
  /** 選んでいる日付。空文字なら、指定なし */
  date: string;
  /** サーバーの今日。時計を取得できるまでは null */
  today: string | null;
  onChange: (date: string) => void;
  /** 日付を選んだあとで、「指定なし」に戻せるようにするか */
  isOptional?: boolean;
  /** 指定がないときに、カレンダーを開く日。空文字なら今日 */
  near?: string;
}

/** 日付を、カレンダーから選ぶ欄。 */
export function DateField(props: DateFieldProps) {
  const { label, error, date, today, onChange, isOptional, near } = props;
  const calendar = useCalendar();
  const openAt = date || near || today;
  return (
    <Field label={label} error={error}>
      {(control) => (
        <div>
          <button
            {...control}
            type="button"
            aria-label={`${label} ${date ? formatDate(date) : '指定なし'}`}
            aria-haspopup="dialog"
            disabled={!openAt}
            onClick={calendar.open}
          >
            {date ? (
              <>
                <span>{formatYear(date)}</span>
                <span>{formatMonthDay(date)}</span>
              </>
            ) : (
              '指定なし'
            )}
          </button>
          {calendar.isOpen && openAt && (
            <Calendar
              date={date || null}
              openAt={openAt}
              today={today}
              hasToday={today !== null}
              onSelect={(selected) => onChange(selected ?? today ?? '')}
              onClear={isOptional && date ? () => onChange('') : undefined}
              onClose={calendar.close}
            />
          )}
        </div>
      )}
    </Field>
  );
}
