import type { Maintenance } from '../shared/api.ts';
import type { MaintenanceInput } from '../shared/maintenance.ts';
import type { Database } from './database.ts';
import { conflict, maintenanceNotFound } from './errors.ts';
import { findOccupiedRooms } from './slots.ts';

const COLUMNS = `id, version, room, date, start_time AS startTime, end_time AS endTime, reason,
  created_at AS createdAt, released_at AS releasedAt`;

/** その日の整備。解除したものを除き、開始時刻、室名の順に並べる。 */
export function listMaintenances(db: Database, date: string): Maintenance[] {
  return db
    .prepare<[string], Maintenance>(
      `SELECT ${COLUMNS} FROM maintenances
       WHERE date = ? AND released_at IS NULL
       ORDER BY start_time, room`,
    )
    .all(date);
}

/** 整備の1件。解除したものも読む。id は、URLに書かれた文字のまま渡す。 */
export function readMaintenance(db: Database, id: string): Maintenance {
  const maintenance = db
    .prepare<[number | null], Maintenance>(`SELECT ${COLUMNS} FROM maintenances WHERE id = ?`)
    .get(/^[1-9]\d*$/.test(id) ? Number(id) : null);
  if (!maintenance) throw maintenanceNotFound();
  return maintenance;
}

/** 整備を追加する。枠がふさがっていれば、競合にする。書き込みの中で呼ぶ。 */
export function createMaintenance(db: Database, input: MaintenanceInput, now: string): Maintenance {
  if (findOccupiedRooms(db, input).includes(input.room)) throw conflict();
  const maintenance = db
    .prepare<unknown[], Maintenance>(
      `INSERT INTO maintenances (room, date, start_time, end_time, reason, created_at)
       VALUES (@room, @date, @startTime, @endTime, @reason, @now)
       RETURNING ${COLUMNS}`,
    )
    .get({ ...input, now });
  if (!maintenance) throw new Error('追加した整備を読めません');
  return maintenance;
}

/** 整備を解除し、版を上げる。 */
export function releaseMaintenance(db: Database, { id }: Maintenance, now: string): Maintenance {
  const released = db
    .prepare<unknown[], Maintenance>(
      `UPDATE maintenances SET version = version + 1, released_at = ? WHERE id = ?
       RETURNING ${COLUMNS}`,
    )
    .get(now, id);
  if (!released) throw new Error('解除した整備を読めません');
  return released;
}
