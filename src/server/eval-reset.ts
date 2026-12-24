import { StartupError } from './errors.ts';
import { resetEvaluationDatabase } from './evaluation.ts';
import { readResetOptions } from './options.ts';

try {
  const { db } = readResetOptions(process.argv.slice(2));
  resetEvaluationDatabase(db);
  console.log(`評価用の予約データを初期状態にしました: ${db}`);
} catch (error) {
  console.error(error instanceof StartupError ? error.message : error);
  process.exitCode = 1;
}
