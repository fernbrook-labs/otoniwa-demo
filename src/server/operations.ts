import type { Clock } from './clock.ts';
import { type Database, write } from './database.ts';
import { ApiError } from './errors.ts';

interface Operation {
  /** 画面が確定操作ごとに作る番号 */
  key: string;
  /** 要求の内容。同じ番号を、違う内容に使っていないかを確かめる */
  request: unknown;
}

/**
 * 確定操作を、1つのトランザクションで1回だけ行い、応答を返す。work には、確定する時点の日時を渡す。
 *
 * 同じ番号の要求がもう一度届いたら、何も行わずに、保存してある応答を返す。
 * 途中で例外が起きれば、番号の記録も含めて何も残らないので、同じ番号でやり直せる。
 */
export function runOnce<T>(
  db: Database,
  clock: Clock,
  { key, request }: Operation,
  work: (now: string) => T,
): T {
  const content = JSON.stringify(request);
  return write(db, () => {
    const saved = db
      .prepare<[string], { request: string; response: string }>(
        'SELECT request, response FROM operations WHERE key = ?',
      )
      .get(key);
    if (saved) {
      if (saved.request === content) return JSON.parse(saved.response);
      throw new ApiError('bad_request', 'この番号は、別の内容の操作に使われています。');
    }
    // 書き込みの順番を待つ間に時刻が過ぎることがあるので、ここまで来てから読む
    const now = clock.now();
    const response = work(now);
    db.prepare(
      `INSERT INTO operations (key, request, status, response, created_at)
       VALUES (?, ?, 200, ?, ?)`,
    ).run(key, content, JSON.stringify(response), now);
    return response;
  });
}

/** その番号の操作への応答。反映されていなければ null。 */
export function findResponse(db: Database, key: string): unknown {
  const response = db
    .prepare<[string], string>('SELECT response FROM operations WHERE key = ?')
    .pluck()
    .get(key);
  return response === undefined ? null : JSON.parse(response);
}
