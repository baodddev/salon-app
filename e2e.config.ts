import type { E2EConfig } from 'e2e';
import { web } from '@e2e-dev/web';

const browserOpts = {
  browser: 'chromium' as const,
  locale: 'vi-VN',
  timezoneId: 'Asia/Ho_Chi_Minh',
};

export default {
  targets: [
    {
      name: 'customer',
      engine: web(browserOpts),
      app: {
        url: process.env.E2E_CUSTOMER_URL ?? 'http://localhost:5173',
      },
    },
    {
      name: 'staff',
      engine: web(browserOpts),
      app: {
        url: process.env.E2E_STAFF_URL ?? 'http://localhost:5174',
      },
    },
  ],
  retries: 0,
} satisfies E2EConfig;
