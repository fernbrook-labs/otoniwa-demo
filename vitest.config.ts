import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // npm の起動を待つ試験があるので、初期値の5秒より長くする
    testTimeout: 30_000,
  },
});
