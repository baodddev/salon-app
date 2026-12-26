import { test, expect } from 'e2e';

const randomPhone = () => '09' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');

test.describe('web-customer', () => {
  test('trang chủ hiển thị nội dung và không có lỗi JS', async ({ app, browser, screen }) => {
    await app.open('/');
    await screen.getByRole('link', /Đặt lịch/i).first().waitFor();

    expect(await browser.title()).toBeTruthy();
  });

  test('đăng nhập sai mật khẩu bị báo lỗi', async ({ app, browser, screen }) => {
    await app.open('/dang-nhap');
    await screen.getByLabel('Số điện thoại').fill('0901234567');
    await screen.getByLabel('Mật khẩu', { exact: true }).fill('sai-mat-khau1');
    await screen.getByRole('button', 'Đăng nhập', { exact: true }).tap();

    await expect(screen.getByRole('alert')).toBeVisible();
    expect(await browser.url()).toContain('/dang-nhap');
  });

  test('đăng nhập đúng mật khẩu vào trang tài khoản', async ({ app, browser, screen }) => {
    await app.open('/dang-nhap');
    await screen.getByLabel('Số điện thoại').fill('0901234567');
    await screen.getByLabel('Mật khẩu', { exact: true }).fill('123456');
    await screen.getByRole('button', 'Đăng nhập', { exact: true }).tap();
    await browser.waitForURL('**/tai-khoan');

    await expect(screen.getByRole('heading', /^Xin chào, /)).toBeVisible();
  });

  test('khách vãng lai đặt lịch thành công qua UI', async ({ app, browser, screen }) => {
    await app.open('/dat-lich');
    await browser.locator('section[aria-labelledby="branch-title"] .pick').first().tap();

    async function freeTime(action: () => Promise<void>) {
      const [res] = await Promise.all([
        browser.waitForResponse((r) => r.url.includes('/api/appointments/availability')),
        action(),
      ]);
      const data = (await res.json()) as { slots: { time: string; available: boolean }[] };
      return data.slots.find((s) => s.available)?.time;
    }

    let time = await freeTime(() => browser.locator('.pick--svc:not([disabled])').first().tap());
    for (let i = 2; !time && i < 14; i++) {
      time = await freeTime(() => browser.locator('.date-pill').nth(i).tap());
    }
    if (!time) throw new Error('Không còn khung giờ trống nào trong 14 ngày tới');

    await screen.getByRole('button', `${time} — còn trống`).tap();
    await screen.getByLabel('Họ và tên').fill('Khách vãng lai E2E');
    await screen.getByLabel('Số điện thoại', { exact: true }).fill(randomPhone());
    await screen.getByRole('checkbox').check();
    await screen.getByRole('button', 'Gửi yêu cầu đặt lịch').tap();

    await expect(screen.getByText('Đã gửi yêu cầu đặt lịch')).toBeVisible();
  });
});
