import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    viewport: { width: 1440, height: 840 },
    locale: 'ja-JP',
    // 端末のタイムゾーンを使う誤りに気づけるよう、店と違う地域にしておく
    timezoneId: 'America/New_York',
  },
});
