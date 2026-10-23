import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// /api được chuyển tiếp sang backend NestJS khi chạy dev
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@salon/shared': path.resolve(__dirname, '../../packages/shared/src'),
    },
    dedupe: ['react', 'react-dom'],
  },
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000' } },
});
