import { expectNotice } from './support/confirmation.ts';
import { expectRooms, fill, openPanel } from './support/new-reservation.ts';
import { fieldOf, fieldsOf, historyOf, openDetail } from './support/reservation-detail.ts';
import { expect, test } from './support/test.ts';

// 固定した日時は進まない。13:30からの予約を13:00からに変えれば、同じ時刻のまま入室まで進める
test.use({ now: '2027-01-16T13:00:00' });

for (const viewport of [
  { width: 1440, height: 840 },
  { width: 390, height: 844 },
]) {
  test(`幅${viewport.width}pxで、1つの予約を登録し、変更し、入室から精算まで続けて進められる`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const dialog = page.getByRole('dialog');
    const press = (name: string) => dialog.getByRole('button', { name, exact: true }).click();
    const expectCounts = (reservations: number, roomsInUse: number) =>
      expect(page.getByText(`予約 ${reservations} 件　／　利用中 ${roomsInUse} 室`)).toBeVisible();
    await page.goto('/');
    await expectCounts(7, 2);

    const conditions = { startTime: '13:30', people: '6', room: 'D', groupName: '夜風' };
    await fill(await openPanel(page), conditions);
    await press('確認へ進む');
    await press('予約を確定');
    await expectNotice(page, 'R0008を登録しました料金 5,400円D室1月16日（土）13:30 – 15:00');
    await expectCounts(8, 2);

    await openDetail(page, '夜風');
    await press('変更');
    await fill(dialog, { startTime: '13:00', duration: '120' });
    await expectRooms(dialog, ['D室定員10名7,200円']);
    await press('確認へ進む');
    expect(await fieldsOf(dialog)).toEqual([
      ['予約番号', 'R0008'],
      ['利用日時', '1月16日（土）13:30 – 15:00→1月16日（土）13:00 – 15:00'],
      ['差額', '＋1,800円'],
      ['変更後の総額', '7,200円'],
    ]);
    await press('変更を確定');
    await expectNotice(
      page,
      'R0008を変更しました総額 7,200円差額 ＋1,800円D室1月16日（土）13:00 – 15:00',
    );

    await openDetail(page, '夜風');
    await press('入室');
    await press('入室を確定');
    await expectNotice(page, 'R0008を入室にしましたD室1月16日（土）13:00 – 15:00');
    await expectCounts(8, 3);

    await openDetail(page, '夜風');
    await press('精算');
    await expect(fieldOf(dialog, '請求額')).toHaveText('7,200円');
    await dialog.getByRole('radio', { name: 'カード' }).check();
    await press('精算を確定');
    await expectNotice(page, 'R0008を精算しましたカード 7,200円D室');
    await expectCounts(8, 2);

    await openDetail(page, '夜風');
    await expect(fieldOf(dialog, '状態')).toHaveText('精算済');
    await expect(historyOf(page).getByRole('listitem')).toHaveText([
      '1月16日（土）13:00作成',
      '1月16日（土）13:00変更利用日時1月16日（土）13:30 – 15:00→1月16日（土）13:00 – 15:00料金5,400円→7,200円',
      '1月16日（土）13:00入室',
      '1月16日（土）13:00精算カード 7,200円',
    ]);
    await press('閉じる');

    await page.getByRole('link', { name: '売上' }).click();
    await expect(page.getByRole('definition')).toHaveText([
      '3件',
      '3,000円',
      '13,200円',
      '16,200円',
    ]);
    await expect(
      page.getByRole('table', { name: '精算の明細' }).getByRole('row').last(),
    ).toHaveText('R0008 13:00:00 D カード 7,200円', { useInnerText: true });
  });
}
