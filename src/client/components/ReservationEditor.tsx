import type { Reservation } from '../../shared/api.ts';
import type { ReservationInput } from '../../shared/booking.ts';
import { contentOf, hasChanges, toContent } from '../../shared/changes.ts';
import { formatTimeRange } from '../../shared/datetime.ts';
import { trimText } from '../../shared/text.ts';
import { showLedger } from '../date.ts';
import { showNotice } from '../notice.ts';
import { completePanel } from '../router.tsx';
import { OperationForm, type OperationFormProps } from './OperationForm.tsx';
import { type Draft, ReservationFields, type ReservationForm } from './ReservationFields.tsx';

interface ReservationEditorProps
  extends Omit<OperationFormProps<ReservationInput>, 'lead' | 'check' | 'fields'> {
  form: ReservationForm;
  now: string;
}

/** 予約の入力から確定まで。登録と変更で共用する。 */
export function ReservationEditor({ form, now, ...props }: ReservationEditorProps) {
  return (
    <OperationForm
      {...props}
      lead="この内容でよければ、確定してください。"
      check={form.check}
      fields={(serverErrors, onEdit) => (
        <ReservationFields
          form={form}
          errors={{ ...form.errors, ...serverErrors }}
          now={now}
          onChange={(changes) => {
            form.change(changes);
            onEdit();
          }}
        />
      )}
    />
  );
}

interface Result {
  /** 「R0008を登録しました」など */
  title: string;
  /** 知らせに添える料金 */
  prices: string[];
}

/** 確定できたら、パネルを閉じて、その日の台帳で知らせる。draft は、いまの入力。 */
export function showResult(
  reservation: Reservation,
  { title, prices }: Result,
  draft: Draft,
  now: string,
): void {
  completePanel(() => {
    showLedger(reservation.date, now.slice(0, 10));
    showNotice({
      title,
      details: [...prices, `${reservation.room}室`, formatTimeRange(reservation)],
      // 応答が届かないまま入力を直しても、先に届いた内容のほうが反映されている
      ...(!isSameContent(reservation, draft) && { warning: '入力を直す前の内容です。' }),
    });
  });
}

function isSameContent(reservation: Reservation, draft: Draft): boolean {
  const input = {
    ...draft,
    // 登録できたあとに空室を取り直すと、その部屋は候補から外れて、選んでいない状態になる
    room: draft.room ?? reservation.room,
    groupName: trimText(draft.groupName),
    memo: trimText(draft.memo),
  };
  return !hasChanges(contentOf(reservation), toContent(input));
}
