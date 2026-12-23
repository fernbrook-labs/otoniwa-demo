import { useState } from 'react';
import type { AvailabilityResponse } from '../../shared/api.ts';
import {
  type BookingConditions,
  checkBookingConditions,
  DURATIONS,
  earliestStartTime,
  PEOPLE,
  START_TIMES,
} from '../../shared/booking.ts';
import { isBefore } from '../../shared/datetime.ts';
import type { RoomId } from '../../shared/rooms.ts';
import { useApi } from '../api.ts';
import type { ServerClock } from '../clock.ts';
import { DateField } from './DateField.tsx';
import { FieldRow, SelectField } from './Field.tsx';
import { LoadNotice } from './LoadNotice.tsx';
import styles from './NewReservationPanel.module.css';
import { Panel } from './Panel.tsx';
import { RoomChoices } from './RoomChoices.tsx';

/** 開いたときに引き継ぐ値。部屋と開始時刻は、台帳の空きマスから開いたときだけある。 */
interface InitialValues {
  date: string;
  room?: RoomId;
  startTime?: string;
}

/** 予約を追加するパネル。条件を選ぶと、空いている部屋を表示する。 */
export function NewReservationPanel({ clock, ...initial }: InitialValues & { clock: ServerClock }) {
  return (
    <Panel title="予約を追加">
      {clock.now ? (
        <NewReservationForm {...initial} now={clock.now} />
      ) : (
        <LoadNotice failed={clock.failed} loading={clock.loading} onRetry={clock.synchronize} />
      )}
    </Panel>
  );
}

function NewReservationForm({ now, ...initial }: InitialValues & { now: string }) {
  const [date, setDate] = useState(initial.date);
  // 自分で選ぶまでは、利用日を変えるたびに、最も早い時刻を選び直す
  const [isStartChosen, setIsStartChosen] = useState(initial.startTime !== undefined);
  const [startTime, setStartTime] = useState(initial.startTime ?? defaultStartTime(date, now));
  const [durationMinutes, setDurationMinutes] = useState(90);
  const [people, setPeople] = useState(1);
  const [room, setRoom] = useState(initial.room ?? null);

  const conditions = { date, startTime, durationMinutes, people };
  const errors = checkBookingConditions(conditions, now);
  const search = useApi<AvailabilityResponse>(errors ? null : availabilityPath(conditions));

  // 候補から消えた部屋は、選んでいない状態に戻す
  const rooms = search.data?.rooms;
  if (room && rooms && !rooms.some((candidate) => candidate.room === room)) setRoom(null);

  const changeDate = (selected: string) => {
    setDate(selected);
    if (!isStartChosen) setStartTime(defaultStartTime(selected, now));
  };

  const changeStartTime = (selected: string) => {
    setStartTime(selected);
    setIsStartChosen(true);
  };

  return (
    <>
      <div className={styles.conditions}>
        <DateField
          label="利用日"
          error={errors?.date}
          date={date}
          today={now.slice(0, 10)}
          onChange={changeDate}
        />
        <FieldRow>
          <SelectField
            label="開始時刻"
            error={errors?.startTime}
            value={startTime}
            onChange={changeStartTime}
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
            error={errors?.durationMinutes}
            value={durationMinutes}
            onChange={(value) => setDurationMinutes(Number(value))}
          >
            {DURATIONS.map((minutes) => (
              <option key={minutes} value={minutes}>
                {minutes}分
              </option>
            ))}
          </SelectField>
          <SelectField
            label="人数"
            error={errors?.people}
            value={people}
            onChange={(value) => setPeople(Number(value))}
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
        conditions={errors ? null : conditions}
        search={search}
        selected={room}
        onSelect={setRoom}
      />
    </>
  );
}

/** 最も早く始められる時刻。残っていなければ、どの選択肢でもない空文字にする。 */
function defaultStartTime(date: string, now: string): string {
  return earliestStartTime(date, now) ?? '';
}

function availabilityPath(conditions: BookingConditions): string {
  const { date, startTime, durationMinutes, people } = conditions;
  const query = new URLSearchParams({
    date,
    startTime,
    durationMinutes: String(durationMinutes),
    people: String(people),
  });
  return `/api/availability?${query}`;
}
