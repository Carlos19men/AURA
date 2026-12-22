import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts'],
    // Las suites de persistencia comparten la base PostgreSQL local y limpian
    // sus datos; ejecutarlas en paralelo provoca carreras entre suites.
    fileParallelism: false,
    // Las integraciones PostgreSQL encadenan varias operaciones por prueba.
    testTimeout: 30000,
  },
});
