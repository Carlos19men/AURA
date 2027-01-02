import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    fileParallelism: false,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    env: {
      G1_AUTH_MODE: 'local_double',
      // Las pruebas nunca llaman al proveedor real, aunque la clave esté exportada.
      GEMINI_API_KEY: '',
      // Las pruebas envían los eventos académicos de forma explícita.
      SYNCACADEMIA_EVENT_DISPATCH_INTERVAL_MS: '0',
    },
  },
});
