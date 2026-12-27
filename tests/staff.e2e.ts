import { test, expect } from 'e2e';

async function loginStaff(
  app: { open: (path: string) => Promise<void> },
  browser: { locator: (s: string) => any; waitForURL: (u: any) => Promise<void> },
  username: string,
  password: string,
  expectedUrl: string,
) {
  await app.open('/dang-nhap');
  await browser.locator('input[name="username"]').fill(username);
  await browser.locator('input[name="password"]').fill(password);
  await browser.locator('button[type="submit"]').tap();
  await browser.waitForURL(expectedUrl);
}

test.describe('web-staff', () => {
  test('đăng nhập sai mật khẩu bị từ chối và ở lại trang đăng nhập', async ({ app, browser, screen }) => {
    await app.open('/dang-nhap');
    await browser.locator('input[name="username"]').fill('owner');
    await browser.locator('input[name="password"]').fill('sai-mat-khau');
    await browser.locator('button[type="submit"]').tap();

    await expect(screen.getByRole('alert')).toBeVisible();
    expect(await browser.url()).toContain('/dang-nhap');
  });

  test('owner mở các màn hình quản lý cốt lõi không lỗi 403/5xx', async ({ app, browser, screen }) => {
    await loginStaff(app, browser, 'owner', '123456', '**/tong-quan');

    const routes = [
      '/tong-quan',
      '/lich-hom-nay',
      '/phuc-vu',
      '/hoa-don',
      '/chot-ket',
      '/duyet-giam-gia',
      '/cham-soc-quay-lai',
      '/khach-hang',
      '/kho',
      '/danh-gia',
      '/khuyen-mai',
      '/nhan-vien',
      '/chi-nhanh',
    ];

    for (const route of routes) {
      await app.open(route);
      await screen.getByRole('main').waitFor();
    }

    await expect(screen.getByRole('main')).toBeVisible();
  });

  test('lễ tân bị chặn các trang chỉ dành cho owner (/tong-quan, /danh-gia)', async ({ app, browser, screen }) => {
    await loginStaff(app, browser, 'letan', '123456', '**/lich-hom-nay');
    await app.open('/tong-quan');

    await expect(screen.getByText(/không có quyền|403/i).first()).toBeVisible();
  });

  test('walk-in queue -> gọi vào (hoặc báo ngoài giờ & hủy hàng chờ)', async ({ app, browser, screen }) => {
    const suffix = String(Date.now()).slice(-6);
    const queueName = `Walk-in e2e ${suffix}`;
    const customerName = `Hồ sơ e2e ${suffix}`;
    const phone = `09${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

    await loginStaff(app, browser, 'letan', '123456', '**/lich-hom-nay');
    await app.open('/hang-cho-walk-in');
    await screen.getByRole('heading', 'Hàng chờ walk-in').waitFor();

    const token = await browser.evaluate(() => localStorage.getItem('salon_token'));
    const svcRes = await browser.evaluate(async (tok) => {
      const r = await fetch('/api/services', { headers: { Authorization: `Bearer ${tok}` } });
      return r.json();
    }, token);
    const service = (svcRes as { id: number; name: string; status: string; basePrice: number; needsAssistant: boolean; durationMinutes: number }[])
      .filter((s) => s.status === 'ACTIVE' && s.basePrice > 0 && !s.needsAssistant)
      .sort((a, b) => a.durationMinutes - b.durationMinutes)[0];
    if (!service) throw new Error('Không tìm thấy dịch vụ hoạt động phù hợp');

    await screen.getByLabel('Tên khách', { exact: true }).fill(queueName);
    await browser.locator('select[name="serviceId"]').selectOption(service.name);
    const [addRes] = await Promise.all([
      browser.waitForResponse((r) => new URL(r.url).pathname === '/api/walk-in-queue' && r.status === 201),
      screen.getByRole('button', 'Thêm vào hàng chờ').tap(),
    ]);
    const entry = (await addRes.json()) as { id: number };

    const row = screen.getByRole('article', queueName, { exact: true });
    await row.getByText(/Đã chờ \d+ phút/).waitFor();
    const [callRes] = await Promise.all([
      browser.waitForResponse((r) => new URL(r.url).pathname === `/api/walk-in-queue/${entry.id}/call`),
      row.getByRole('button', 'Gọi vào').tap(),
    ]);

    if (callRes.status === 400 || callRes.status === 422) {
      // Ngoài giờ phục vụ: UI phải báo lỗi rõ ràng, API rollback về WAITING và cho phép bỏ khách khỏi hàng chờ
      await screen.getByRole('alert').waitFor();
      await row.getByRole('button', 'Bỏ khỏi hàng').tap();
      await Promise.all([
        browser.waitForResponse((r) => new URL(r.url).pathname === `/api/walk-in-queue/${entry.id}/cancel`),
        screen.getByRole('button', 'Xác nhận bỏ khỏi hàng').tap(),
      ]);
      await expect(row).toBeHidden();
      return;
    }

    expect(callRes.status).toBe(201);
    const session = (await callRes.json()) as { id: number; code: string };

    await screen.getByRole('main').getByRole('link', 'Đang phục vụ', { exact: true }).tap();
    const card = screen.getByRole('article', `Phiên ${session.code}`, { exact: true });
    await card.getByRole('button', 'Gắn khách', { exact: true }).tap();
    await screen.getByLabel('Họ tên khách', { exact: true }).fill(customerName);
    await screen.getByLabel('Số điện thoại', { exact: true }).fill(phone);
    await Promise.all([
      browser.waitForResponse((r) => new URL(r.url).pathname === `/api/sessions/${session.id}/customer`),
      screen.getByRole('button', 'Lưu hồ sơ khách').tap(),
    ]);
    await card.getByText(customerName, { exact: true }).waitFor();

    await Promise.all([
      browser.waitForResponse((r) => new URL(r.url).pathname === `/api/sessions/${session.id}/start`),
      card.getByRole('button', 'Bắt đầu phục vụ').tap(),
    ]);
    await Promise.all([
      browser.waitForResponse((r) => new URL(r.url).pathname === `/api/sessions/${session.id}/complete`),
      card.getByRole('button', 'Hoàn tất phục vụ').tap(),
    ]);
    const [invRes] = await Promise.all([
      browser.waitForResponse((r) => new URL(r.url).pathname === `/api/sessions/${session.id}/invoice`),
      card.getByRole('button', 'Lập hóa đơn').tap(),
    ]);
    const invoice = (await invRes.json()) as { id: number };
    await browser.waitForURL(`**/hoa-don/${invoice.id}`);
    await Promise.all([
      browser.waitForResponse((r) => new URL(r.url).pathname === `/api/invoices/${invoice.id}/payments`),
      screen.getByRole('button', 'Xác nhận đã nhận tiền').tap(),
    ]);

    await expect(screen.getByText(/^Hóa đơn đã thanh toán đủ/)).toBeVisible();
  });
});
