/** 部屋の定員と料金。料金は税込で、人数や曜日では変わらない。 */
export const ROOMS = [
  { id: 'A', capacity: 4, pricePer30Minutes: 1000 },
  { id: 'B', capacity: 6, pricePer30Minutes: 1200 },
  { id: 'C', capacity: 8, pricePer30Minutes: 1500 },
  { id: 'D', capacity: 10, pricePer30Minutes: 1800 },
] as const;

export type Room = (typeof ROOMS)[number];
export type RoomId = Room['id'];

export function roomOf(id: RoomId): Room {
  const room = ROOMS.find((candidate) => candidate.id === id);
  if (!room) throw new Error(`部屋がありません: ${id}`);
  return room;
}

/** 「3,000円」 */
export function formatPrice(price: number): string {
  return `${price.toLocaleString('ja-JP')}円`;
}

/** 「＋800円」「−800円」「0円」 */
export function formatDifference(difference: number): string {
  const sign = difference > 0 ? '＋' : difference < 0 ? '−' : '';
  return sign + formatPrice(Math.abs(difference));
}

/** 予約の料金（円）。予約は30分単位なので、必ず整数になる。 */
export function priceOf(id: RoomId, minutes: number): number {
  return (roomOf(id).pricePer30Minutes * minutes) / 30;
}
