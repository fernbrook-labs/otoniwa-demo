import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const projectDir = path.resolve(import.meta.dirname, '../..');

interface ServerSetting {
  /** package.json にある起動コマンド。省くと、通常の起動 */
  script?: 'start' | 'eval:start';
  /** コマンドに足す引数 */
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

/** 実際の起動コマンドでサーバーを動かし、接続できるようになるまで待つ。 */
export async function startServer(setting: ServerSetting): Promise<TestServer> {
  const { script = 'start', args, appDir = projectDir, env } = setting;
  const child = spawn(process.execPath, [...readScript(appDir, script), ...args], {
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

/**
 * 起動コマンドの引数を package.json から読む。
 * npm を挟むと、止めたときにサーバーの本体が残ることがあるので、中身を直接動かす。
 */
function readScript(appDir: string, name: string): string[] {
  const { scripts } = JSON.parse(readFileSync(path.join(appDir, 'package.json'), 'utf8'));
  const [command, ...args] = scripts[name].split(' ');
  if (command !== 'node') throw new Error(`node で始まるコマンドではありません: ${scripts[name]}`);
  return args;
}
