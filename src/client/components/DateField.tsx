import { formatDate } from '../../shared/datetime.ts';
import { Calendar, useCalendar } from './Calendar.tsx';
import { Field } from './Field.tsx';

interface DateFieldProps {
  label: string;
  error: string | undefined;
  date: string;
  today: string;
  onChange: (date: string) => void;
}

/** 日付を、カレンダーから選ぶ欄。 */
export function DateField({ label, error, date, today, onChange }: DateFieldProps) {
  const calendar = useCalendar();
  return (
    <Field label={label} error={error}>
      {(control) => (
        <div>
          <button
            {...control}
            type="button"
            aria-label={`${label} ${formatDate(date)}`}
            aria-haspopup="dialog"
            onClick={calendar.open}
          >
            {formatDate(date)}
          </button>
          {calendar.isOpen && (
            <Calendar
              date={date}
              today={today}
              hasToday
              onSelect={(selected) => onChange(selected ?? today)}
              onClose={calendar.close}
            />
          )}
        </div>
      )}
    </Field>
  );
}
