// Chạy với Vite đang mở: node --test src/sl13.browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5173';

test('SL-13: chi nhánh, đặt lại và chính sách cọc', async () => {
  const browser = await chromium.launch(process.env.E2E_BROWSER_CHANNEL ? { channel: process.env.E2E_BROWSER_CHANNEL } : {});
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', (error) => console.error('PAGE ERROR:', error));
  const branchA = { id: 1, name: 'Chi nhánh A', address: 'Địa chỉ A', openTime: '08:00', closeTime: '20:00' };
  const branchB = { id: 2, name: 'Chi nhánh B', address: 'Địa chỉ B', openTime: '09:00', closeTime: '21:00' };
  const service = { id: 10, name: 'Cắt tóc', category: 'CẮT', audience: 'LONG', status: 'ACTIVE', basePrice: 100000, durationMinutes: 30 };
  const stylists = [{ id: 11, fullName: 'Thợ A', branchId: 1, skills: [service] }, { id: 12, fullName: 'Thợ B', branchId: 2, skills: [service] }];
  const appointment = { id: 100, code: 'LH100', status: 'COMPLETED', startAt: '2026-11-01T03:00:00Z', endAt: '2026-11-01T04:00:00Z', branch: branchB, items: [{ id: 1, service, leadStylist: stylists[1] }] };
  let sent;
  const queries = [];
  await page.addInitScript(() => localStorage.setItem('salon_token', 'test'));
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api', '');
    let data = [];
    if (path === '/salon-info') data = { name: 'Salon', address: 'A', openTime: '08:00', closeTime: '20:00', hotline: '0900000000', cancelLockHours: 2, graceMinutes: 15, depositRate: 35, depositMinAmount: 150000 };
    if (path === '/services') data = [service];
    if (path === '/branches') data = [branchA, branchB];
    if (path === '/stylists') data = stylists;
    if (path.startsWith('/reviews/stylist/')) data = { average: null, count: 0, reviews: [] };
    if (path === '/auth/me') data = { role: 'CUSTOMER', name: 'Khách', customerId: 1 };
    if (path === '/appointments/mine') data = [appointment];
    if (path === '/customers/me') data = { customer: { fullName: 'Khách', phone: '0901234567', code: 'K1', isMember: true, firstVisitPromoUsed: true }, invoices: [] };
    if (path === '/appointments/availability') { queries.push(url.searchParams.get('branchId')); data = { slots: [{ time: '10:00', available: true }], totalDuration: 30, totalPrice: 100000, depositRequired: false }; }
    if (path === '/appointments' && request.method() === 'POST') { sent = request.postDataJSON(); data = { ...appointment, status: 'BOOKED', depositStatus: 'NOT_REQUIRED', depositAmount: 0 }; }
    await route.fulfill({ json: data });
  });
  try {
    await page.goto(`${BASE}/`);
    await page.getByRole('heading', { name: 'Chi nhánh B' }).waitFor();
    await page.goto(`${BASE}/tai-khoan`);
    await page.getByRole('link', { name: 'Đặt lại', exact: true }).click();
    await page.getByRole('button', { name: /Chi nhánh B/ }).waitFor();
    assert.equal(await page.getByRole('button', { name: /Chi nhánh B/ }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.getByRole('button', { name: /Thợ B/ }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.getByRole('button', { name: /Cắt tóc/ }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.getByRole('button', { name: /Thợ A/ }).count(), 0);
    await page.getByRole('button', { name: /Chi nhánh A/ }).click();
    await page.getByRole('button', { name: /Thợ A/ }).waitFor();
    assert.equal(await page.getByRole('button', { name: /Thợ B/ }).count(), 0);
    await page.getByRole('button', { name: /Chi nhánh B/ }).click();
    await page.getByRole('button', { name: /Thợ B/ }).click();
    await page.getByRole('button', { name: /10:00 —/ }).click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Gửi yêu cầu đặt lịch' }).click();
    assert.equal(sent.branchId, 2);
    assert.equal(sent.stylistId, 12);
    assert.deepEqual(sent.serviceIds, [10]);
    assert.ok(queries.includes('2'));
    await page.goto(`${BASE}/chinh-sach`);
    await page.getByText(/35% giá tạm tính/).waitFor();
    assert.match(await page.locator('#dat-coc').innerText(), /150[.\s]000/);
  } finally {
    await browser.close();
  }
});
