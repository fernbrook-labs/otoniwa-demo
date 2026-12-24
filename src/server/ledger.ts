import type { LedgerResponse } from '../shared/api.ts';
import type { Database } from './database.ts';
import { listMaintenances } from './maintenances.ts';
import { listReservations } from './reservations.ts';

/** 1日分の台帳。予約と整備は、同じ時点の内容を読む。 */
export function readLedger(db: Database, date: string): LedgerResponse {
  return db.transaction(() => {
    const reservations = listReservations(db, date);
    const inUse = reservations.filter(({ status }) => status === 'in_use');
    return {
      date,
      reservationCount: reservations.length,
      roomsInUse: new Set(inUse.map(({ room }) => room)).size,
      reservations,
      maintenances: listMaintenances(db, date),
    };
  })();
}
