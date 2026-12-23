import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import SQLite from 'better-sqlite3';
import { StartupError } from './errors.ts';
import { SCHEMA_VERSIONS } from './schema.ts';

export type Database = SQLite.Database;

/** DBの用途。作ったときに決まり、あとから変わらない。 */
export type DatabasePurpose = 'normal' | 'evaluation';

interface OpenOptions {
  /** evaluation なら、評価用のDBだけを開く。normal なら、どちらも開く */
  purpose: DatabasePurpose;
  /** なければ作るか */
  create: boolean;
}

/** 予約データのファイルを開く。必要なら作り、構造を最新の版にそろえる。 */
export function openDatabase(file: string, options: OpenOptions): Database {
  if (!options.create && !existsSync(file)) throw notPrepared(file);
  let db: Database | undefined;
  try {
    if (options.create) mkdirSync(path.dirname(file), { recursive: true });
    db = new SQLite(file);
    prepare(db, file, options);
    return db;
  } catch (error) {
    db?.close();
    if (error instanceof StartupError) throw error;
    const reason = (error as NodeJS.ErrnoException).code ?? error;
    throw new StartupError(`予約データを開けません（${reason}）: ${file}`);
  }
}

function prepare(db: Database, file: string, { purpose, create }: OpenOptions): void {
  write(db, () => {
    const isEmpty = db.prepare('SELECT count(*) = 0 FROM sqlite_schema').pluck().get() === 1;
    if (isEmpty) {
      if (!create) throw notPrepared(file);
      migrate(db);
      db.prepare('INSERT INTO database_info (purpose) VALUES (?)').run(purpose);
      return;
    }
    // 拒否するファイルを変えてしまわないように、構造を更新する前に確かめる
    const actual = readPurpose(db);
    if (!actual) throw new StartupError(`音庭の予約データではありません: ${file}`);
    if (purpose === 'evaluation' && actual !== 'evaluation') {
      throw new StartupError(`通常用の予約データなので、評価用には使えません: ${file}`);
    }
    if (versionOf(db) > SCHEMA_VERSIONS.length) {
      throw new StartupError(`新しい版のアプリで作られた予約データなので、開けません: ${file}`);
    }
    migrate(db);
  });
}

function readPurpose(db: Database): unknown {
  const table = db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'database_info'").get();
  return table && db.prepare('SELECT purpose FROM database_info').pluck().get();
}

function versionOf(db: Database): number {
  return db.pragma('user_version', { simple: true }) as number;
}

/** 足りない版だけを、順に当てる。 */
export function migrate(db: Database, versions: readonly string[] = SCHEMA_VERSIONS): void {
  write(db, () => {
    for (const sql of versions.slice(versionOf(db))) db.exec(sql);
    db.pragma(`user_version = ${versions.length}`);
  });
}

/**
 * 書き込みのトランザクション。途中で例外が起きたら、すべて取り消す。
 *
 * 最初に書き込みのロックを取るので、中で読んだ内容は、書き終わるまでほかから変えられない。
 */
export function write<T>(db: Database, work: () => T): T {
  return db.transaction(work).immediate();
}

function notPrepared(file: string): StartupError {
  return new StartupError(
    `評価用の予約データがありません。先に npm run eval:reset を実行してください: ${file}`,
  );
}
