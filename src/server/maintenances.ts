import type { Maintenance } from '../shared/api.ts';
import type { Database } from './database.ts';

const COLUMNS = `id, version, room, date, start_time AS startTime, end_time AS endTime, reason,
  created_at AS createdAt`;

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
