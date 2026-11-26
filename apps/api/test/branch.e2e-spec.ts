import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/main';
import { addMinutes, vnDateString, vnDateTime } from '../src/common/time';

/**
 * Phân quyền theo chi nhánh (SL-08) trên CSDL thật (cần `npm run seed -- --reset` trước).
 * Seed: CN-01 có lễ tân `letan`, CN-02 chưa có lễ tân nên test tự tạo lễ tân và quản lý cho CN-02.
 */
describe('Đa chi nhánh (e2e)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let owner: string;
  let desk1: string; // lễ tân CN-01
  let desk2: string; // lễ tân CN-02
  let manager2: string; // quản lý CN-02
  let cn1: number;
  let cn2: number;
  // Cách ngày của flow.e2e một tuần để không tranh khung giờ; tránh CN/T2 để cả hai ca đều làm.
  let date = vnDateString(addMinutes(new Date(), 8 * 24 * 60));
  while ([0, 1].includes(new Date(date + 'T00:00:00Z').getUTCDay())) date = vnDateString(addMinutes(vnDateTime(date, '12:00'), 24 * 60));

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const login = async (username: string, password = '123456') =>
    (await http.post('/api/auth/login').send({ username, password }).expect(201)).body.accessToken as string;
  const claims = (token: string) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());

  /** Chủ salon tạo nhân viên kèm tài khoản ở chi nhánh `branchId`, rồi đăng nhập và đổi mật khẩu lần đầu. */
  const staffAt = async (branchId: number, position: string, fullName: string) => {
    const e = (await http.post('/api/employees').set(auth(owner)).send({ fullName, position, branchId, password: 'tam1234' }).expect(201)).body;
    const first = await login(e.code, 'tam1234');
    return (await http.post('/api/auth/change-password').set(auth(first)).send({ oldPassword: 'tam1234', newPassword: 'moi1234' }).expect(201)).body.accessToken as string;
  };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
    owner = await login('owner');
    desk1 = await login('letan');
    const branches = (await http.get('/api/branches').expect(200)).body;
    cn1 = branches.find((b: any) => b.code === 'CN-01').id;
    cn2 = branches.find((b: any) => b.code === 'CN-02').id;
    desk2 = await staffAt(cn2, 'RECEPTIONIST', 'Lễ tân E2E CN2');
    manager2 = await staffAt(cn2, 'BRANCH_MANAGER', 'Quản lý E2E CN2');
  });

  afterAll(() => app.close());

  it('JWT mang chi nhánh của nhân viên', () => {
    expect(claims(desk1).branchId).toBe(cn1);
    expect(claims(desk2).branchId).toBe(cn2);
    expect(claims(manager2)).toMatchObject({ role: 'BRANCH_MANAGER', branchId: cn2 });
  });

  let appt1: number;
  let appt2: number;

  it('đặt lịch ở 2 chi nhánh không ảnh hưởng nhau', async () => {
    const services = (await http.get('/api/services').expect(200)).body;
    const cut = services.find((s: any) => s.code === 'DV-S01').id;
    const slots = async (branchId: number) =>
      (await http.get(`/api/appointments/availability?date=${date}&serviceIds=${cut}&branchId=${branchId}`).expect(200)).body.slots;
    const before2 = await slots(cn2);
    expect(before2.find((s: any) => s.time === '12:00').available).toBe(true);

    // CN-02 chỉ có một thợ chính: đặt 12:00 ở CN-02 thì CN-02 hết chỗ 12:00, CN-01 vẫn còn.
    appt2 = (await http.post('/api/appointments').send({ date, time: '12:00', serviceIds: [cut], branchId: cn2, customer: { fullName: 'Khách CN2', phone: '0912000202' } }).expect(201)).body.id;
    expect((await slots(cn2)).find((s: any) => s.time === '12:00').available).toBe(false);
    expect((await slots(cn1)).find((s: any) => s.time === '12:00').available).toBe(true);

    // Đặt ở CN-01 không làm đổi khung giờ trống của CN-02.
    const mid2 = await slots(cn2);
    appt1 = (await http.post('/api/appointments').send({ date, time: '12:00', serviceIds: [cut], branchId: cn1, customer: { fullName: 'Khách CN1', phone: '0912000101' } }).expect(201)).body.id;
    expect(await slots(cn2)).toEqual(mid2);

    // Lễ tân đặt lịch không ghi chi nhánh thì lịch nằm ở chi nhánh của lễ tân.
    const byDesk2 = (await http.post('/api/appointments').set(auth(desk2)).send({ date, time: '15:00', serviceIds: [cut], customer: { fullName: 'Khách quầy CN2', phone: '0912000203' } }).expect(201)).body;
    expect(byDesk2.branch.id).toBe(cn2);
  });

  it('lễ tân chi nhánh A không xem được dữ liệu chi nhánh B', async () => {
    const list = async (t: string, q = '') => (await http.get(`/api/appointments?date=${date}${q}`).set(auth(t)).expect(200)).body.map((a: any) => a.id);
    expect(await list(desk1)).toContain(appt1);
    expect(await list(desk1)).not.toContain(appt2);
    expect(await list(desk2)).toEqual(expect.arrayContaining([appt2]));
    expect(await list(desk2)).not.toContain(appt1);
    // Chủ salon chọn chi nhánh qua ?branchId=, bỏ trống thì thấy tất cả.
    expect(await list(owner, `&branchId=${cn2}`)).not.toContain(appt1);
    expect(await list(owner)).toEqual(expect.arrayContaining([appt1, appt2]));

    // Hỏi thẳng dữ liệu chi nhánh khác → 403
    await http.get(`/api/appointments?date=${date}&branchId=${cn1}`).set(auth(desk2)).expect(403);
    await http.get(`/api/appointments/${appt1}`).set(auth(desk2)).expect(403);
    await http.post(`/api/appointments/${appt1}/confirm`).set(auth(desk2)).expect(403);
    await http.get(`/api/appointments/${appt2}`).set(auth(desk2)).expect(200);
    await http.get(`/api/invoices?branchId=${cn1}`).set(auth(desk2)).expect(403);
    await http.get(`/api/sessions?branchId=${cn1}`).set(auth(desk2)).expect(403);
    await http.get(`/api/inventory/products?branchId=${cn1}`).set(auth(desk2)).expect(403);
    await http.get(`/api/employees?branchId=${cn1}`).set(auth(desk2)).expect(403);
    await http.get(`/api/equipment?branchId=${cn1}`).set(auth(desk2)).expect(403);
    await http.get(`/api/reports/today?branchId=${cn1}`).set(auth(desk2)).expect(403);
    await http.post('/api/appointments').set(auth(desk2)).send({ date, time: '16:00', serviceIds: [1], branchId: cn1, customer: { fullName: 'X', phone: '0912000204' } }).expect(403);

    // Danh sách không lọc chỉ trả dữ liệu chi nhánh mình
    const staff = (await http.get('/api/employees').set(auth(desk2)).expect(200)).body;
    expect(staff.every((e: any) => e.branch.id === cn2)).toBe(true);
    const equipment = (await http.get('/api/equipment').set(auth(desk2)).expect(200)).body;
    expect(equipment.length).toBeGreaterThan(0);
    expect(equipment.every((e: any) => e.code.includes('B2'))).toBe(true);
  });

  it('chuyển kho từ CN-01 sang CN-02 và kho theo chi nhánh', async () => {
    const products1 = (await http.get('/api/inventory/products').set(auth(desk1)).expect(200)).body;
    const shampoo = products1.find((p: any) => p.sku === 'SP-001');
    const stock2 = async () => (await http.get('/api/inventory/products').set(auth(desk2)).expect(200)).body.find((p: any) => p.sku === 'SP-001')?.stock ?? 0;
    const before = await stock2();

    // Lễ tân CN-02 không được rút hàng từ kho CN-01
    await http.post('/api/inventory/transfers').set(auth(desk2)).send({ fromBranchId: cn1, toBranchId: cn2, lines: [{ productId: shampoo.id, quantity: 1 }] }).expect(403);
    // Lễ tân CN-01 chuyển hàng từ kho mình sang CN-02
    const t = (await http.post('/api/inventory/transfers').set(auth(desk1)).send({ fromBranchId: cn1, toBranchId: cn2, lines: [{ productId: shampoo.id, quantity: 2 }] }).expect(201)).body;
    expect(t.reference).toMatch(/^PC-/);

    expect(await stock2()).toBe(before + 2);
    const after1 = (await http.get('/api/inventory/products').set(auth(desk1)).expect(200)).body.find((p: any) => p.sku === 'SP-001');
    expect(after1.stock).toBe(shampoo.stock - 2);
    // Mỗi lễ tân chỉ thấy tồn kho chi nhánh mình; phiếu chuyển hiện ở cả hai bên
    const own = (await http.get('/api/inventory/products').set(auth(desk2)).expect(200)).body;
    expect(own.every((p: any) => p.branch.id === cn2)).toBe(true);
    for (const tok of [desk1, desk2]) {
      const refs = (await http.get('/api/inventory/transfers').set(auth(tok)).expect(200)).body.map((x: any) => x.reference);
      expect(refs).toContain(t.reference);
    }
  });

  it('báo cáo theo chi nhánh: quản lý chỉ xem chi nhánh mình, tổng các chi nhánh bằng toàn hệ thống', async () => {
    const q = `from=${vnDateString(new Date())}&to=${date}`;
    const all = (await http.get(`/api/reports/summary?${q}`).set(auth(owner)).expect(200)).body;
    const r1 = (await http.get(`/api/reports/summary?${q}&branchId=${cn1}`).set(auth(owner)).expect(200)).body;
    const r2 = (await http.get(`/api/reports/summary?${q}&branchId=${cn2}`).set(auth(owner)).expect(200)).body;
    expect(r1.revenue + r2.revenue).toBe(all.revenue);
    expect(r1.appointments.total + r2.appointments.total).toBe(all.appointments.total);
    expect(r2.appointments.total).toBeGreaterThanOrEqual(2);

    // Quản lý CN-02 xem báo cáo không cần chọn chi nhánh = báo cáo CN-02 của chủ salon
    const mine = (await http.get(`/api/reports/summary?${q}`).set(auth(manager2)).expect(200)).body;
    expect(mine).toEqual(r2);
    await http.get(`/api/reports/summary?${q}&branchId=${cn1}`).set(auth(manager2)).expect(403);
    // Quản lý làm được việc của lễ tân trong chi nhánh mình, lễ tân vẫn không xem được báo cáo tổng hợp
    await http.get(`/api/appointments/${appt2}`).set(auth(manager2)).expect(200);
    await http.get(`/api/appointments/${appt1}`).set(auth(manager2)).expect(403);
    await http.get(`/api/reports/summary?${q}`).set(auth(desk2)).expect(403);
  });
});
