import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts'],
    env: {
      G1_AUTH_MODE: 'local_double',
      // Las pruebas nunca llaman al proveedor real, aunque la clave esté exportada.
      GEMINI_API_KEY: '',
      // Las pruebas envían los eventos académicos de forma explícita.
      SYNCACADEMIA_EVENT_DISPATCH_INTERVAL_MS: '0',
    },
    // Las suites de persistencia comparten la base PostgreSQL local y limpian
    // sus datos; ejecutarlas en paralelo provoca carreras entre suites.
    fileParallelism: false,
    // Las integraciones PostgreSQL encadenan varias operaciones por prueba.
    testTimeout: 30000,
  },
});
