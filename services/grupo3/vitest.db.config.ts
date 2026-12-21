import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['test/database/**/*.db.ts'], fileParallelism: false, testTimeout: 15000 },
});
