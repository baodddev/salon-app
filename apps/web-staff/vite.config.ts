import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiTarget = process.env.SALON_STAFF_API_TARGET ?? 'http://localhost:3000';

// /api được chuyển tiếp sang backend NestJS khi chạy dev
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@salon/shared': path.resolve(__dirname, '../../packages/shared/src'),
    },
    dedupe: ['react', 'react-dom'],
  },
  server: { port: 5174, proxy: { '/api/realtime': { target: apiTarget, ws: true }, '/api': apiTarget } },
});
