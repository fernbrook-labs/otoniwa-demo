import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';

const projectDir = path.resolve(import.meta.dirname, '../..');

interface ServerSetting {
  args: string[];
  /** アプリのフォルダー。省くと、このリポジトリ */
  appDir?: string;
  env?: NodeJS.ProcessEnv;
}

export interface TestServer {
  url: string;
  /** これまでに表示した内容 */
  output(): string;
  stop(): Promise<void>;
}

/** 実際の起動ファイルでサーバーを動かし、接続できるようになるまで待つ。 */
export async function startServer(setting: ServerSetting): Promise<TestServer> {
  const { args, appDir = projectDir, env } = setting;
  // npm を挟むと、止めたときにサーバーの本体が残ることがあるので、npm start と同じ中身を直接動かす
  const child = spawn(process.execPath, ['src/server/main.ts', ...args], {
    cwd: appDir,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let output = '';
  const url = await new Promise<string>((resolve, reject) => {
    const read = (data: Buffer) => {
      output += data;
      const started = output.match(/音庭を起動しました: (http:\S+)\//);
      if (started?.[1]) resolve(started[1]);
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.once('error', reject);
    child.once('exit', (code) =>
      reject(new Error(`サーバーが終了コード${code}で終わりました\n${output}`)),
    );
  });

  return {
    url,
    output: () => output,
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill();
      await once(child, 'exit');
    },
  };
}
