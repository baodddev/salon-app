// E2E web khách: đăng ký, đăng nhập, đặt lịch không cần tài khoản.
// Cần hệ thống chạy bằng Docker (đọc OTP từ log container api) và có dữ liệu mẫu (docker compose up -d --build). Chạy: npm run test:e2e
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { chromium } from 'playwright';

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const TIMEOUT = 15000;
const randomPhone = () => '09' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});

/** Mã OTP API vừa "gửi SMS" tới `phone`, đọc từ log container api (SMS là giả lập). */
async function otpFor(phone) {
  const root = new URL('../../..', import.meta.url);
  for (let i = 0; i < 10; i++) {
    const code = execSync('docker compose logs --no-color api', { cwd: root, encoding: 'utf8' }).match(new RegExp(`cho ${phone}: [0-9]{6}`, 'g'))?.at(-1)?.slice(-6);
    if (code) return code;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Không thấy OTP gửi tới ${phone} trong log api`);
}

/** Mỗi test một context riêng để không dùng chung token đăng nhập. */
async function page() {
  const ctx = await browser.newContext({ locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' });
  const p = await ctx.newPage();
  p.setDefaultTimeout(TIMEOUT);
  return p;
}

test('đăng ký thành viên mới rồi vào trang tài khoản', async () => {
  const p = await page();
  await p.goto(`${BASE}/dang-ky`);
  await p.getByLabel('Họ và tên').fill('Khách E2E');
  const phone = randomPhone();
  await p.getByLabel('Số điện thoại (dùng để đăng nhập)').fill(phone);
  await p.getByLabel('Mật khẩu', { exact: true }).fill('e2e123');
  await p.getByLabel('Nhập lại mật khẩu', { exact: true }).fill('e2e123');
  await p.getByRole('checkbox').check();
  await p.getByRole('button', { name: 'Đăng ký', exact: true }).click();
  await p.getByLabel('Mã OTP').fill(await otpFor(phone));
  await p.getByRole('button', { name: 'Đăng ký', exact: true }).click();
  await p.waitForURL('**/tai-khoan');
  await p.getByRole('heading', { name: 'Xin chào, Khách E2E' }).waitFor();
  await p.context().close();
});

test('đăng nhập sai mật khẩu bị báo lỗi, đúng mật khẩu thì vào tài khoản', async () => {
  const p = await page();
  await p.goto(`${BASE}/dang-nhap`);
  await p.getByLabel('Số điện thoại').fill('0901234567');
  await p.getByLabel('Mật khẩu', { exact: true }).fill('sai-mat-khau1');
  await p.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await p.getByRole('alert').waitFor();
  assert.ok(p.url().endsWith('/dang-nhap'));

  await p.getByLabel('Mật khẩu', { exact: true }).fill('123456');
  await p.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await p.waitForURL('**/tai-khoan');
  await p.getByRole('heading', { name: /^Xin chào, / }).waitFor();
  await p.context().close();
});

test('khách vãng lai đặt lịch thành công', async () => {
  const p = await page();
  await p.goto(`${BASE}/dat-lich`);
  await p.locator('section[aria-labelledby="branch-title"] .pick').first().click();
  // Lấy giờ trống từ chính response availability mà trang vừa gọi, tránh đọc DOM cũ.
  async function freeTime(action) {
    const [res] = await Promise.all([p.waitForResponse((r) => r.url().includes('/api/appointments/availability')), action()]);
    return (await res.json()).slots.find((s) => s.available)?.time;
  }
  // Ngày mặc định là ngày mai (ô thứ 2); hết giờ trống thì thử các ngày sau.
  let time = await freeTime(() => p.locator('.pick--svc:not([disabled])').first().click());
  for (let i = 2; !time && i < 14; i++) time = await freeTime(() => p.locator('.date-pill').nth(i).click());
  assert.ok(time, 'Không còn khung giờ trống nào trong 14 ngày tới');
  await p.getByRole('button', { name: `${time} — còn trống` }).click();

  await p.getByLabel('Họ và tên').fill('Khách vãng lai E2E');
  await p.getByLabel('Số điện thoại', { exact: true }).fill(randomPhone());
  await p.getByRole('checkbox').check();
  await p.getByRole('button', { name: 'Gửi yêu cầu đặt lịch' }).click();
  await p.getByText('Đã gửi yêu cầu đặt lịch').waitFor();
  await p.context().close();
});
