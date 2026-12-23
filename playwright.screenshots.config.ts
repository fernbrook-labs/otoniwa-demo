import { defineConfig } from '@playwright/test';
import config from './playwright.config.ts';

/** 受け入れ試験の記録に載せる画像の撮影。検証のたびに画像が変わらないように、npm run e2e から分ける。 */
export default defineConfig(config, { testMatch: 'screenshots.ts' });
