import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.db.spec.ts'],
    // Workers claim any pending job, so files must not share the database at the same time.
    fileParallelism: false,
  },
});
