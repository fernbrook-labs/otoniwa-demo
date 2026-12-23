import { type ReactNode, type Ref, useId } from 'react';
import styles from './Field.module.css';

/** 入力の部品に、そのまま付ける属性。 */
interface ControlProps {
  id: string;
  className: string;
  'aria-describedby': string | undefined;
}

interface FieldProps {
  label: string;
  /** 正しくない理由。正しければ undefined */
  error: string | undefined;
  children: (control: ControlProps) => ReactNode;
}

/** 名前、入力、正しくない理由を並べた欄。 */
export function Field({ label, error, children }: FieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        className: `${styles.control} ${error ? styles.invalid : ''}`,
        'aria-describedby': error && errorId,
      })}
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}

/** 短い欄を、横に3つ並べる。 */
export function FieldRow({ children }: { children: ReactNode }) {
  return <div className={styles.row}>{children}</div>;
}

interface TextFieldProps {
  label: string;
  error: string | undefined;
  value: string;
  onChange: (value: string) => void;
  /** 改行のある長い文も入れられるようにするか */
  multiline?: boolean;
}

/** 文を入力する欄。 */
export function TextField({ label, error, value, onChange, multiline }: TextFieldProps) {
  const Control = multiline ? 'textarea' : 'input';
  return (
    <Field label={label} error={error}>
      {(control) => (
        <Control
          {...control}
          aria-invalid={error !== undefined}
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

interface SelectFieldProps {
  label: string;
  error: string | undefined;
  value: string | number;
  onChange: (value: string) => void;
  /** 選択肢（<option>） */
  children: ReactNode;
}

/** 選択肢から1つ選ぶ欄。 */
export function SelectField({ label, error, value, onChange, children }: SelectFieldProps) {
  return (
    <Field label={label} error={error}>
      {(control) => (
        <select
          {...control}
          aria-invalid={error !== undefined}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          {children}
        </select>
      )}
    </Field>
  );
}

interface ChoiceFieldProps {
  label: string;
  /** 選んでいないことを知らせる文など。正しければ undefined */
  error: string | undefined;
  /** 結果を待つ間など、選び直せなくするか */
  disabled?: boolean;
  ref?: Ref<HTMLFieldSetElement>;
  children: ReactNode;
}

/** 並んだ中から1つ選ぶ欄。選択肢には Choice を並べる。 */
export function ChoiceField({ label, error, disabled, ref, children }: ChoiceFieldProps) {
  const errorId = useId();
  return (
    <fieldset
      ref={ref}
      className={styles.choices}
      tabIndex={-1}
      disabled={disabled}
      aria-describedby={error && errorId}
    >
      <legend>{label}</legend>
      {children}
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
    </fieldset>
  );
}

interface ChoiceProps {
  /** 同じ欄の選択肢には、同じ名前を付ける */
  name: string;
  value: string;
  checked: boolean;
  onSelect: () => void;
  children: ReactNode;
}

export function Choice({ name, value, checked, onSelect, children }: ChoiceProps) {
  return (
    <label className={styles.choice}>
      <input type="radio" name={name} value={value} checked={checked} onChange={onSelect} />
      {children}
    </label>
  );
}
