import { useState } from 'react';
import type { AvailabilityResponse } from '../../shared/api.ts';
import {
  type BookingConditions,
  checkBookingConditions,
  DURATIONS,
  earliestStartTime,
  GROUP_NAME_LENGTH,
  type InputErrors,
  MEMO_LENGTH,
  PEOPLE,
  parseReservationInput,
  type ReservationInput,
  START_TIMES,
} from '../../shared/booking.ts';
import { isBefore } from '../../shared/datetime.ts';
import type { RoomId } from '../../shared/rooms.ts';
import { type ApiResult, useApi } from '../api.ts';
import fieldsStyles from '../styles/fields.module.css';
import { DateField } from './DateField.tsx';
import { FieldRow, SelectField, TextField } from './Field.tsx';
import { RoomChoices } from './RoomChoices.tsx';

/** 欄に初めから入れておく値。省いた項目は、決まった初期値にする。 */
export interface InitialValues {
  date: string;
  startTime?: string | undefined;
  durationMinutes?: number;
  people?: number;
  room?: RoomId | undefined;
  groupName?: string;
  memo?: string;
}

/** 入力の途中の内容。 */
export type Draft = Omit<ReservationInput, 'room'> & { room: RoomId | null };

export interface ReservationForm {
  draft: Draft;
  /** 欄に出す理由。部屋、団体名、メモの分は、一度確かめてから出す */
  errors: InputErrors;
  search: ApiResult<AvailabilityResponse>;
  /** 選んでいたのに、候補から外れた部屋 */
  lostRoom: RoomId | null;
  change: (changes: Partial<Draft>) => void;
  /** 入力を確かめる。すべて正しければ、登録する内容を返す */
  check: () => ReservationInput | null;
}

/**
 * 予約の入力。段階を進めても消えないように、欄を表示する部品の外で持つ。
 *
 * 変更するときは、その予約の番号を excluding に渡し、いまの枠を空いているとみなして部屋を探す。
 */
export function useReservationForm(
  initial: InitialValues,
  now: string,
  excluding?: string,
): ReservationForm {
  const [draft, setDraft] = useState<Draft>(() => ({
    date: initial.date,
    startTime: initial.startTime ?? defaultStartTime(initial.date, now),
    durationMinutes: initial.durationMinutes ?? 90,
    people: initial.people ?? 1,
    room: initial.room ?? null,
    groupName: initial.groupName ?? '',
    memo: initial.memo ?? '',
  }));
  // 自分で選ぶまでは、利用日を変えるたびに、最も早い時刻を選び直す
  const [isStartChosen, setIsStartChosen] = useState(initial.startTime !== undefined);
  const [lostRoom, setLostRoom] = useState<RoomId | null>(null);
  const [isChecked, setIsChecked] = useState(false);

  const conditionErrors = checkBookingConditions(draft, now);
  const search = useApi<AvailabilityResponse>(
    conditionErrors ? null : availabilityPath(draft, excluding),
  );
  const rooms = search.data?.rooms;

  // 候補から消えた部屋は、選んでいない状態に戻す
  if (draft.room && rooms && !rooms.some(({ room }) => room === draft.room)) {
    setLostRoom(draft.room);
    setDraft({ ...draft, room: null });
  }

  const { input, errors } = parseReservationInput(draft, now);

  const change = (changes: Partial<Draft>) => {
    const next = { ...draft, ...changes };
    if (changes.startTime !== undefined) setIsStartChosen(true);
    else if (changes.date !== undefined && !isStartChosen) {
      next.startTime = defaultStartTime(changes.date, now);
    }
    if (changes.room) setLostRoom(null);
    setDraft(next);
  };

  return {
    draft,
    errors: (isChecked ? errors : conditionErrors) ?? {},
    search,
    lostRoom,
    change,
    check() {
      setIsChecked(true);
      // 空室を調べ終わるまでは、選んだ部屋が空いているか分からない
      return rooms ? input : null;
    },
  };
}

interface ReservationFieldsProps {
  form: ReservationForm;
  errors: InputErrors;
  now: string;
  onChange: (changes: Partial<Draft>) => void;
}

/** 予約の条件、部屋、団体名、メモの欄。 */
export function ReservationFields({ form, errors, now, onChange }: ReservationFieldsProps) {
  const { draft } = form;
  const { date, startTime, durationMinutes, people, room, groupName, memo } = draft;
  return (
    <>
      <div className={fieldsStyles.fields}>
        <DateField
          label="利用日"
          error={errors.date}
          date={date}
          today={now.slice(0, 10)}
          onChange={(value) => onChange({ date: value })}
        />
        <FieldRow>
          <SelectField
            label="開始時刻"
            error={errors.startTime}
            value={startTime}
            onChange={(value) => onChange({ startTime: value })}
          >
            {!startTime && <option value="">なし</option>}
            {START_TIMES.map((time) => (
              <option key={time} disabled={isBefore(date, time, now)}>
                {time}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="利用時間"
            error={errors.durationMinutes}
            value={durationMinutes}
            onChange={(value) => onChange({ durationMinutes: Number(value) })}
          >
            {DURATIONS.map((minutes) => (
              <option key={minutes} value={minutes}>
                {minutes}分
              </option>
            ))}
          </SelectField>
          <SelectField
            label="人数"
            error={errors.people}
            value={people}
            onChange={(value) => onChange({ people: Number(value) })}
          >
            {PEOPLE.map((count) => (
              <option key={count} value={count}>
                {count}人
              </option>
            ))}
          </SelectField>
        </FieldRow>
      </div>
      <RoomChoices
        conditions={checkBookingConditions(draft, now) ? null : draft}
        search={form.search}
        selected={room}
        lost={form.lostRoom}
        error={errors.room}
        onSelect={(value) => onChange({ room: value })}
      />
      <div className={fieldsStyles.fields}>
        <TextField
          label={`団体名（必須・${GROUP_NAME_LENGTH}文字まで）`}
          error={errors.groupName}
          value={groupName}
          onChange={(value) => onChange({ groupName: value })}
        />
        <TextField
          label={`メモ（任意・${MEMO_LENGTH}文字まで）`}
          error={errors.memo}
          value={memo}
          onChange={(value) => onChange({ memo: value })}
          multiline
        />
      </div>
    </>
  );
}

/** 最も早く始められる時刻。残っていなければ、どの選択肢でもない空文字にする。 */
function defaultStartTime(date: string, now: string): string {
  return earliestStartTime(date, now) ?? '';
}

function availabilityPath(conditions: BookingConditions, excluding?: string): string {
  const { date, startTime, durationMinutes, people } = conditions;
  const query = new URLSearchParams({
    date,
    startTime,
    durationMinutes: String(durationMinutes),
    people: String(people),
    ...(excluding && { excluding }),
  });
  return `/api/availability?${query}`;
}
