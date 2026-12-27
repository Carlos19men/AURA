import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { API_BASE_PATH, CHAT_API_URL_ENV_KEY, DEFAULT_CHAT_API_URL } from './src/constants/config';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const target = env[CHAT_API_URL_ENV_KEY]?.trim() || DEFAULT_CHAT_API_URL;
  const proxy = {
    [API_BASE_PATH]: {
      target,
      changeOrigin: true,
      rewrite: (path: string) => path.replace(/^\/api/, ''),
    },
  };

  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      proxy,
    },
    preview: {
      proxy,
    },
  };
});
