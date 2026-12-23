import { type FormEvent, useRef, useState } from 'react';
import { RESERVATION_STATUSES } from '../../shared/api.ts';
import { checkSearchConditions, type SearchConditions } from '../../shared/search.ts';
import { fromQuery } from '../search.ts';
import { STATUS_NAMES } from '../status.ts';
import buttonStyles from '../styles/button.module.css';
import { DateField } from './DateField.tsx';
import { SelectField, TextField } from './Field.tsx';
import styles from './SearchForm.module.css';

interface SearchFormProps {
  /** 最後に検索した条件（URLの引数） */
  query: string;
  today: string | null;
  onSubmit: (conditions: SearchConditions) => void;
}

/** 予約を探す条件の欄。「検索」を押すまでは、URLも結果も変えない。 */
export function SearchForm({ query, today, onSubmit }: SearchFormProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState(() => fromQuery(query));

  // 検索したときも、条件の解除やブラウザの「戻る」でも、欄を結果の条件に合わせる
  const [shownQuery, setShownQuery] = useState(query);
  if (query !== shownQuery) {
    setShownQuery(query);
    setDraft(fromQuery(query));
  }

  const errors = checkSearchConditions(draft) ?? {};
  const change = (changes: Partial<SearchConditions>) => setDraft({ ...draft, ...changes });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const invalid = formRef.current?.querySelector<HTMLElement>('[aria-describedby]');
    if (invalid) invalid.focus();
    else onSubmit(draft);
  };

  return (
    <form
      ref={formRef}
      className={styles.form}
      aria-label="予約を探す条件"
      noValidate
      onSubmit={handleSubmit}
    >
      <div className={styles.keyword}>
        <TextField
          label="予約番号か、団体名の一部"
          error={errors.keyword}
          value={draft.keyword}
          onChange={(keyword) => change({ keyword })}
        />
      </div>
      <DateField
        label="利用日の始まり"
        error={errors.from}
        date={draft.from}
        today={today}
        onChange={(from) => change({ from })}
        isOptional
        near={draft.to}
      />
      <DateField
        label="利用日の終わり"
        error={errors.to}
        date={draft.to}
        today={today}
        onChange={(to) => change({ to })}
        isOptional
        near={draft.from}
      />
      <SelectField
        label="状態"
        error={errors.status}
        value={draft.status}
        onChange={(status) => change({ status })}
      >
        <option value="">すべて</option>
        {RESERVATION_STATUSES.map((status) => (
          <option key={status} value={status}>
            {STATUS_NAMES[status]}
          </option>
        ))}
      </SelectField>
      <button type="submit" className={buttonStyles.primary}>
        検索
      </button>
    </form>
  );
}
