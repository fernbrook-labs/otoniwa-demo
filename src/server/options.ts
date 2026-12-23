import { parseArgs } from 'node:util';
import { isLocalDateTime } from '../shared/datetime.ts';

export interface ServerOptions {
  port: number;
  host: string;
  /** 固定する日時。固定しないときは null */
  now: string | null;
}

/** サーバーを始められない理由。message をそのまま利用者に見せる。 */
export class StartupError extends Error {}

const USAGE = '例: npm start -- --port 8080 --now 2027-01-16T12:15:00';

export function readOptions(args: string[]): ServerOptions {
  const values = parse(args);
  return { port: readPort(values.port), host: values.host, now: readNow(values.now) };
}

function parse(args: string[]) {
  try {
    const { values } = parseArgs({
      args,
      options: {
        port: { type: 'string', default: '3000' },
        host: { type: 'string', default: '0.0.0.0' },
        now: { type: 'string' },
      },
    });
    return values;
  } catch {
    throw new StartupError(
      `起動時の引数が正しくありません。使えるのは --port、--host、--now で、それぞれ値が必要です。\n${USAGE}`,
    );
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

function readNow(text: string | undefined): string | null {
  if (text === undefined) return null;
  if (!isLocalDateTime(text)) {
    throw new StartupError(
      `--now には、実在する日本時間の日時を 2027-01-16T12:15:00 の形で指定してください（指定された値: ${text}）。`,
    );
  }
  return `${text}+09:00`;
}
