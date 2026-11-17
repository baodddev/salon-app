import { chromium } from './node_modules/playwright/index.mjs';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const screenshotsDir = process.env.STAFF_E2E_SCREENSHOTS_DIR ?? path.resolve(__dirname, '../../docs/screenshots');
const staffUrl = process.env.STAFF_E2E_URL ?? 'http://localhost:5174';
const apiUrl = process.env.STAFF_E2E_API_URL ?? 'http://localhost:3000';

if (!fs.existsSync(screenshotsDir)) {
  fs.mkdirSync(screenshotsDir, { recursive: true });
}

async function verifyWalkIn(browser, login) {
  const page = await browser.newPage();
  const suffix = randomUUID().slice(0, 8);
  const queueName = `Walk-in E2E ${suffix}`;
  const customerName = `Hồ sơ E2E ${suffix}`;

  async function submit(button, method, pathname, json = true) {
    const [response] = await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === pathname && r.request().method() === method),
      button.click(),
    ]);
    assert.ok(response.ok(), `${method} ${pathname} → ${response.status()}: ${await response.text()}`);
    return json ? response.json() : undefined;
  }

  try {
    await login(page, 'letan', '123456');
    await page.getByRole('link', { name: 'Hàng chờ walk-in', exact: true }).click();
    await page.waitForURL('**/hang-cho-walk-in');
    await page.getByRole('heading', { name: 'Hàng chờ walk-in' }).waitFor();

    const catalog = await page.request.get(new URL('/api/services', page.url()).href, { headers: {
      Authorization: `Bearer ${await page.evaluate(() => localStorage.getItem('salon_token'))}`,
    } });
    assert.ok(catalog.ok(), 'Không tải được danh mục dịch vụ');
    const candidates = (await catalog.json())
      .filter((service) => service.status === 'ACTIVE' && service.basePrice > 0 && !service.needsAssistant)
      .sort((a, b) => a.durationMinutes - b.durationMinutes);
    assert.ok(candidates.length, 'Thiếu dịch vụ đang hoạt động, có giá dương và không cần thợ phụ');
    const service = candidates[0];

    async function enqueue(name) {
      await page.getByLabel('Tên khách', { exact: true }).fill(name);
      await page.locator('select[name="serviceId"]').selectOption(String(service.id));
      return submit(page.getByRole('button', { name: 'Thêm vào hàng chờ' }), 'POST', '/api/walk-in-queue');
    }

    const entry = await enqueue(queueName);
    const row = page.getByRole('article', { name: queueName, exact: true });
    await row.getByText(/Đã chờ \d+ phút/).waitFor();
    const session = await submit(row.getByRole('button', { name: 'Gọi vào' }), 'POST', `/api/walk-in-queue/${entry.id}/call`);
    await row.waitFor({ state: 'hidden' });
    await page.getByText(`Đã gọi ${queueName} vào phiên ${session.code}`, { exact: true }).waitFor();
    const discardedName = `Bỏ hàng E2E ${suffix}`;
    const discarded = await enqueue(discardedName);
    const discardedRow = page.getByRole('article', { name: discardedName, exact: true });
    await discardedRow.getByRole('button', { name: 'Bỏ khỏi hàng' }).click();
    await submit(page.getByRole('button', { name: 'Xác nhận bỏ khỏi hàng' }), 'POST', `/api/walk-in-queue/${discarded.id}/cancel`, false);
    await discardedRow.waitFor({ state: 'hidden' });

    await page.getByRole('main').getByRole('link', { name: 'Đang phục vụ', exact: true }).click();
    const card = page.getByRole('article', { name: `Phiên ${session.code}`, exact: true });
    const attach = card.getByRole('button', { name: 'Gắn khách', exact: true });
    await attach.click();
    const phone = `0${randomInt(100_000_000, 1_000_000_000)}`;
    await page.getByLabel('Họ tên khách', { exact: true }).fill(customerName);
    await page.getByLabel('Số điện thoại', { exact: true }).fill(phone);
    const updated = await submit(page.getByRole('button', { name: 'Lưu hồ sơ khách' }), 'PATCH', `/api/sessions/${session.id}/customer`);
    assert.ok(updated.customer.id);
    assert.equal(updated.customer.fullName, customerName);
    assert.equal(updated.customer.phone, phone);
    await card.getByText(customerName, { exact: true }).waitFor();
    await attach.waitFor({ state: 'hidden' });

    await submit(card.getByRole('button', { name: 'Bắt đầu phục vụ' }), 'POST', `/api/sessions/${session.id}/start`);
    const completed = await submit(card.getByRole('button', { name: 'Hoàn tất phục vụ' }), 'POST', `/api/sessions/${session.id}/complete`);
    assert.equal(completed.status, 'AWAITING_PAYMENT');
    const invoice = await submit(card.getByRole('button', { name: 'Lập hóa đơn' }), 'POST', `/api/sessions/${session.id}/invoice`);
    assert.equal(invoice.customer.id, updated.customer.id);
    await page.waitForURL(`**/hoa-don/${invoice.id}`);
    await page.getByText(customerName, { exact: true }).waitFor();
    const payment = await submit(page.getByRole('button', { name: 'Xác nhận đã nhận tiền' }), 'POST', `/api/invoices/${invoice.id}/payments`);
    assert.equal(payment.payment.method, 'CASH');
    assert.equal(payment.payment.status, 'SUCCEEDED');
    assert.equal(payment.invoice.id, invoice.id);
    assert.equal(payment.invoice.status, 'PAID');
    await page.reload();
    await page.getByText(customerName, { exact: true }).waitFor();
    await page.getByText(/^Hóa đơn đã thanh toán đủ/).waitFor();
    console.log(`Walk-in E2E passed: ${session.code} → ${invoice.code} (PAID)`);
  } finally {
    await page.close();
  }
}

async function run() {
  console.log('Starting Playwright verification & screenshot capture...');
  const browser = await chromium.launch({ headless: true, channel: process.env.STAFF_E2E_BROWSER_CHANNEL });

  const viewports = [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'mobile', width: 375, height: 812 },
  ];

  const themes = ['dark', 'light'];

  // Helper to set theme in localStorage
  async function setTheme(page, theme) {
    await page.evaluate((t) => {
      localStorage.setItem('atelier-theme', t);
      document.documentElement.setAttribute('data-theme', t);
    }, theme);
  }

  // Helper to login
  async function login(page, username, password) {
    await page.goto(`${staffUrl}/dang-nhap`);
    await page.waitForLoadState('networkidle');
    await page.fill('input[name="username"]', username);
    await page.fill('input[name="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(500);
  }

  try {
    await verifyWalkIn(browser, login);
  } catch (error) {
    await browser.close();
    throw error;
  }

  // 1. Test & Screenshot: /quen-mat-khau
  for (const vp of viewports) {
    for (const th of themes) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
      await page.goto(`${staffUrl}/quen-mat-khau`);
      await setTheme(page, th);
      await page.reload();
      await page.waitForLoadState('networkidle');
      const shotPath = path.join(screenshotsDir, `staff-forgot-${vp.name}-${th}.png`);
      await page.screenshot({ path: shotPath, fullPage: true });
      console.log(`Saved ${shotPath}`);
      await page.close();
    }
  }

  // 2. Test & Screenshot: 404 Page (unauthenticated)
  for (const vp of viewports) {
    for (const th of themes) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
      await page.goto(`${staffUrl}/duong-dan-khong-ton-tai`);
      await setTheme(page, th);
      await page.reload();
      await page.waitForLoadState('networkidle');
      const shotPath = path.join(screenshotsDir, `staff-404-${vp.name}-${th}.png`);
      await page.screenshot({ path: shotPath, fullPage: true });
      console.log(`Saved ${shotPath}`);
      await page.close();
    }
  }

  // 3. Test & Screenshot: Authenticated as OWNER
  for (const vp of viewports) {
    for (const th of themes) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
      await page.goto(`${staffUrl}/dang-nhap`);
      await setTheme(page, th);
      await login(page, 'owner', '123456');

      // 3a. /tai-khoan
      await page.goto(`${staffUrl}/tai-khoan`);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(300);
      let shotPath = path.join(screenshotsDir, `staff-accounts-${vp.name}-${th}.png`);
      await page.screenshot({ path: shotPath, fullPage: true });
      console.log(`Saved ${shotPath}`);

      // 3b. /nhan-vien/tao-moi
      await page.goto(`${staffUrl}/nhan-vien/tao-moi`);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(300);
      shotPath = path.join(screenshotsDir, `staff-new-employee-${vp.name}-${th}.png`);
      await page.screenshot({ path: shotPath, fullPage: true });
      console.log(`Saved ${shotPath}`);

      // 3c. /yeu-cau-mat-khau
      await page.goto(`${staffUrl}/yeu-cau-mat-khau`);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(300);
      shotPath = path.join(screenshotsDir, `staff-password-requests-${vp.name}-${th}.png`);
      await page.screenshot({ path: shotPath, fullPage: true });
      console.log(`Saved ${shotPath}`);

      // 3d. /ho-so
      await page.goto(`${staffUrl}/ho-so`);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(300);
      shotPath = path.join(screenshotsDir, `staff-profile-${vp.name}-${th}.png`);
      await page.screenshot({ path: shotPath, fullPage: true });
      console.log(`Saved ${shotPath}`);

      // 3e. /doi-mat-khau (normal)
      await page.goto(`${staffUrl}/doi-mat-khau`);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(300);
      shotPath = path.join(screenshotsDir, `staff-change-password-${vp.name}-${th}.png`);
      await page.screenshot({ path: shotPath, fullPage: true });
      console.log(`Saved ${shotPath}`);

      await page.close();
    }
  }

  // 4. Test 403 Forbidden: Login as Receptionist (letan), visit /tai-khoan (owner only)
  for (const vp of viewports) {
    for (const th of themes) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
      await page.goto('http://localhost:5174/dang-nhap');
      await setTheme(page, th);
      await login(page, 'letan', '123456');

      await page.goto(`${staffUrl}/tai-khoan`);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(300);
      const shotPath = path.join(screenshotsDir, `staff-403-${vp.name}-${th}.png`);
      await page.screenshot({ path: shotPath, fullPage: true });
      console.log(`Saved ${shotPath}`);
      await page.close();
    }
  }

  // 5. Test Force Password Change:
  // Create an employee with account having mustChangePassword = true, login, verify forced change password screen
  const adminPage = await browser.newPage();
  await adminPage.goto(`${staffUrl}/dang-nhap`);
  await login(adminPage, 'owner', '123456');
  await adminPage.goto(`${staffUrl}/tai-khoan`);
  await adminPage.waitForLoadState('networkidle');

  const token = await adminPage.evaluate(() => localStorage.getItem('salon_token'));
  
  // Call API to create/reset password for ST-002
  const resetRes = await fetch(`${apiUrl}/api/accounts`, {
    headers: { 'Authorization': `Bearer ${token}` }
  }).then(r => r.json());

  const target = Array.isArray(resetRes) ? resetRes.find(r => r.employee.code === 'ST-002') : null;
  if (target && target.account) {
    const patchRes = await fetch(`${apiUrl}/api/accounts/${target.account.id}/reset-password`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'TempPass123' })
    }).then(r => r.json());
    console.log('Reset ST-002 password to TempPass123, tempPassword:', patchRes.temporaryPassword);

    await adminPage.close();

    // Now login as ST-002
    for (const vp of viewports) {
      for (const th of themes) {
        const forcedPage = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
        await forcedPage.goto('http://localhost:5174/dang-nhap');
        await setTheme(forcedPage, th);
        await login(forcedPage, 'ST-002', patchRes.temporaryPassword || 'TempPass123');

        // Check current URL is /doi-mat-khau
        console.log(`ST-002 forced redirect URL: ${forcedPage.url()}`);
        if (!forcedPage.url().includes('/doi-mat-khau')) {
          throw new Error(`Expected redirect to /doi-mat-khau, but got ${forcedPage.url()}`);
        }

        // Try navigating to /ngay-cua-toi, verify it redirects back to /doi-mat-khau
        await forcedPage.goto(`${staffUrl}/ngay-cua-toi`);
        await forcedPage.waitForLoadState('networkidle');
        console.log(`ST-002 after navigating to /ngay-cua-toi: ${forcedPage.url()}`);
        if (!forcedPage.url().includes('/doi-mat-khau')) {
          throw new Error(`ForcePasswordGuard failed: allowed navigation to ${forcedPage.url()}`);
        }

        const shotPath = path.join(screenshotsDir, `staff-change-password-forced-${vp.name}-${th}.png`);
        await forcedPage.screenshot({ path: shotPath, fullPage: true });
        console.log(`Saved ${shotPath}`);
        await forcedPage.close();
      }
    }
  }

  await browser.close();
  console.log('All Playwright tests and screenshots completed successfully!');
}

run().catch((err) => {
  console.error('Error running test script:', err);
  process.exit(1);
});
