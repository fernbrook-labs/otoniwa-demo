import path from 'node:path';
import { type ParseArgsOptionsConfig, parseArgs } from 'node:util';
import { isLocalDateTime } from '../shared/datetime.ts';
import { StartupError } from './errors.ts';

export interface ServerOptions {
  port: number;
  host: string;
  /** 予約データのファイル。絶対パス */
  db: string;
  /** 評価用のDBだけを開くか */
  evaluation: boolean;
  /** 固定する日時。固定しないときは null */
  now: string | null;
}

const DEFAULT_DATABASE = path.resolve(import.meta.dirname, '../../data/otoniwa.db');

const SERVER_USAGE = `使えるのは --port、--host、--db、--now、--evaluation です。--evaluation のほかは、値が必要です。
例: npm start -- --port 8080 --now 2027-01-16T12:15:00`;

export function readServerOptions(args: string[]): ServerOptions {
  const values = parse(args, SERVER_USAGE, {
    port: { type: 'string', default: '3000' },
    host: { type: 'string', default: '0.0.0.0' },
    db: { type: 'string', default: DEFAULT_DATABASE },
    evaluation: { type: 'boolean', default: false },
    now: { type: 'string' },
  });
  return {
    port: readPort(values.port),
    host: readHost(values.host),
    db: readDatabasePath(values.db),
    evaluation: values.evaluation,
    now: readNow(values.now),
  };
}

const RESET_USAGE = `--db に、評価用のDBの場所を指定してください。
例: npm run eval:reset -- --db data/another.db`;

/**
 * 評価用の初期化で使う引数。
 *
 * 通常用の場所に評価用のDBができると、あとで入れた本物の予約まで初期化で消せてしまう。
 * そのため、場所は必ず指定させ、通常用の場所はファイルがなくても拒否する。
 */
export function readResetOptions(args: string[]): { db: string } {
  const values = parse(args, RESET_USAGE, { db: { type: 'string' } });
  if (values.db === undefined) throw new StartupError(`場所の指定がありません。${RESET_USAGE}`);
  const db = readDatabasePath(values.db);
  if (db === DEFAULT_DATABASE) {
    throw new StartupError(`通常用の予約データの場所なので、評価用には使えません: ${db}`);
  }
  return { db };
}

function parse<T extends ParseArgsOptionsConfig>(args: string[], usage: string, options: T) {
  try {
    return parseArgs({ args, options }).values;
  } catch {
    throw new StartupError(`起動時の引数が正しくありません。${usage}`);
  }
}

function readPort(text: string): number {
  const port = Number(text);
  if (!/^\d+$/.test(text) || port > 65535) {
    throw new StartupError(
      `--port には0〜65535の整数を指定してください（指定された値: ${text}）。`,
    );
  }
  return port;
}

function readHost(text: string): string {
  if (!text) throw new StartupError('--host には、受け付けるアドレスを指定してください。');
  return text;
}

function readDatabasePath(text: string): string {
  if (!text) throw new StartupError('--db には、ファイルの場所を指定してください。');
  return path.resolve(text);
}

function readNow(text: string | undefined): string | null {
  if (text === undefined) return null;
  if (!isLocalDateTime(text)) {
    throw new StartupError(
      `--now には、実在する日本時間の日時を 2027-01-16T12:15:00 の形で指定してください（指定された値: ${text}）。`,
    );
  }
  return `${text}+09:00`;
}
