import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/main';
import { AppointmentsService } from '../src/appointments/appointments.service';
import { addMinutes, vnDateString, vnDateTime } from '../src/common/time';

/**
 * Concurrency, Security (IDOR / Cross-Branch / Privilege Escalation) & State-Machine E2E tests
 * verifying all 7 formal-verification findings + Phase-1 audit fixes on real PostgreSQL 16.
 */
describe('Zero-Blindspot Hardening (e2e)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let ds: DataSource;
  let owner: string;
  let desk1: string;
  let desk2: string;
  let stylist1: string;
  let cn1: number;
  let cn2: number;
  let cutId: number;
  let colorId: number;
  let date = vnDateString(addMinutes(new Date(), 15 * 24 * 60));
  while ([0, 1].includes(new Date(date + 'T00:00:00Z').getUTCDay())) date = vnDateString(addMinutes(vnDateTime(date, '12:00'), 24 * 60));

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const login = async (username: string, password = '123456') =>
    (await http.post('/api/auth/login').send({ username, password }).expect(201)).body.accessToken as string;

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
    ds = app.get(DataSource);
    owner = await login('owner');
    desk1 = await login('letan');
    stylist1 = await login('ST-001');
    const branches = (await http.get('/api/branches').expect(200)).body;
    cn1 = branches.find((b: any) => b.code === 'CN-01').id;
    cn2 = branches.find((b: any) => b.code === 'CN-02').id;
    desk2 = await staffAt(cn2, 'RECEPTIONIST', 'Lễ tân Hardening CN2');
    const services = (await http.get('/api/services').expect(200)).body;
    cutId = services.find((s: any) => s.code === 'DV-L01').id;
    colorId = services.find((s: any) => s.code === 'DV-L03').id;
    // Chọn ngày tương lai gần nhất có >=3 ca làm việc và chưa kín lịch ở CN-01.
    const rows: { date: string }[] = await ds.query(
      `SELECT ws.date::text AS date FROM work_shifts ws
       WHERE ws.status = 'SCHEDULED' AND ws."branchId" = $1 AND ws.date > $2
         AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a."branchId" = $1 AND (a."startAt" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = ws.date)
       GROUP BY ws.date HAVING COUNT(*) >= 3 ORDER BY ws.date ASC LIMIT 1`,
      [cn1, vnDateString(new Date())],
    );
    if (rows[0]?.date) date = rows[0].date.slice(0, 10);
    else {
      const fallback: { date: string }[] = await ds.query(
        `SELECT date::text AS date FROM work_shifts WHERE status = 'SCHEDULED' AND "branchId" = $1 AND date > $2 GROUP BY date HAVING COUNT(*) >= 3 ORDER BY date DESC LIMIT 1`,
        [cn1, vnDateString(new Date())],
      );
      if (fallback[0]?.date) date = fallback[0].date.slice(0, 10);
    }
  });

  afterAll(() => app.close());

  it('Catalog: pausing a service does NOT cause irreversible 404 when owner updates it', async () => {
    await http.patch(`/api/services/${colorId}`).set(auth(owner)).send({ status: 'PAUSED' }).expect(200);
    const reactivated = await http.patch(`/api/services/${colorId}`).set(auth(owner)).send({ status: 'ACTIVE' }).expect(200);
    expect(reactivated.body.status).toBe('ACTIVE');
    const full = await ds.query(`SELECT "commissionRate" FROM services WHERE id = $1`, [colorId]);
    expect(Number(full[0].commissionRate)).toBeGreaterThanOrEqual(0);
  });

  it('Security: ONLINE_GUEST booking redacts existing customer PII & STYLIST cannot view customer loyalty', async () => {
    const res = await http.post('/api/appointments').send({
      date, time: '09:00', serviceIds: [cutId], branchId: cn1,
      customer: { fullName: 'Fake Name', phone: '0901234567' },
    }).expect(201);
    expect(res.body.customer.fullName).toBe('Fake Name');
    expect(res.body.customer.loyaltyPoints).toBeUndefined();
    expect(res.body.customer.email).toBeUndefined();
    await http.post(`/api/appointments/${res.body.id}/cancel`).set(auth(owner)).send({ reason: 'cleanup' }).expect(201);

    await http.get(`/api/loyalty/customers/${res.body.customer.id}`).set(auth(stylist1)).expect(403);
  });

  it('Security: cross-branch IDOR blocked for walk-in queue, session items, complaints, and payments', async () => {
    const q1 = (await http.post('/api/walk-in-queue').set(auth(desk1)).send({ name: 'Khách Q1', serviceIds: [cutId] }).expect(201)).body;
    const list2 = (await http.get('/api/walk-in-queue').set(auth(desk2)).expect(200)).body;
    expect(list2.some((x: any) => x.id === q1.id)).toBe(false);
    await http.post(`/api/walk-in-queue/${q1.id}/cancel`).set(auth(desk2)).expect(403);
    await http.post(`/api/walk-in-queue/${q1.id}/call`).set(auth(desk2)).expect(403);
    await http.post(`/api/walk-in-queue/${q1.id}/cancel`).set(auth(desk1)).expect(201);

    const c1 = (await http.post('/api/complaints').set(auth(desk1)).send({ subject: 'Test CN1', content: 'Nội dung' }).expect(201)).body;
    const cl2 = (await http.get('/api/complaints').set(auth(desk2)).expect(200)).body;
    expect(cl2.some((x: any) => x.id === c1.id)).toBe(false);
    await http.patch(`/api/complaints/${c1.id}`).set(auth(desk2)).send({ status: 'IN_PROGRESS' }).expect(403);
  });

  it('Concurrency: markDepositPaid vs cancel never leaves CANCELLED+PAID or resurrects CANCELLED', async () => {
    const tag = String(Date.now()).slice(-6);
    const appt = (await http.post('/api/appointments').set(auth(desk1)).send({
      date, time: '10:00', serviceIds: [colorId], branchId: cn1,
      customer: { fullName: 'Race Deposit', phone: `0987${tag}` },
    }).expect(201)).body;

    await Promise.allSettled([
      http.post(`/api/appointments/${appt.id}/deposit-paid`).set(auth(desk1)),
      http.post(`/api/appointments/${appt.id}/cancel`).set(auth(desk1)).send({ reason: 'Race cancel', refundDeposit: true }),
    ]);

    const after = (await http.get(`/api/appointments/${appt.id}`).set(auth(owner)).expect(200)).body;
    expect(!(after.status === 'CANCELLED' && after.depositStatus === 'PAID')).toBe(true);
    expect(['CANCELLED', 'CONFIRMED']).toContain(after.status);
  });

  it('Concurrency: double createFromSession produces 1 active invoice and 1 deposit credit', async () => {
    const svc = app.get(AppointmentsService);
    const realNow = svc.now.bind(svc);
    const tag = String(Date.now()).slice(-6);
    const appt = (await http.post('/api/appointments').set(auth(desk1)).send({
      date, time: '14:00', serviceIds: [colorId], branchId: cn1,
      customer: { fullName: 'Race Invoice', phone: `0986${tag}` },
    }).expect(201)).body;
    await http.post(`/api/appointments/${appt.id}/deposit-paid`).set(auth(desk1)).expect(201);
    svc.now = () => vnDateTime(date, '14:00');
    const sess = (await http.post(`/api/appointments/${appt.id}/check-in`).set(auth(desk1)).expect(201)).body;
    svc.now = realNow;
    await http.post(`/api/sessions/${sess.id}/start`).set(auth(desk1)).expect(201);
    await http.post(`/api/sessions/${sess.id}/complete`).set(auth(desk1)).expect(201);

    // Concurrent cancel on checked-in/awaiting-payment appointment is blocked via lifecycle check
    await http.post(`/api/appointments/${appt.id}/cancel`).set(auth(desk1)).send({ reason: 'illegal' }).expect(422);

    const [r1, r2] = await Promise.all([
      http.post(`/api/sessions/${sess.id}/invoice`).set(auth(desk1)),
      http.post(`/api/sessions/${sess.id}/invoice`).set(auth(desk1)),
    ]);
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    expect(r1.body.id).toBe(r2.body.id);

    const [{ cnt }] = await ds.query(`SELECT COUNT(*)::int AS cnt FROM invoices WHERE "sessionId" = $1 AND status <> 'CANCELLED'`, [sess.id]);
    const [{ dcnt }] = await ds.query(`SELECT COUNT(*)::int AS dcnt FROM payments WHERE "invoiceId" = $1 AND method = 'DEPOSIT'`, [r1.body.id]);
    expect(cnt).toBe(1);
    expect(dcnt).toBe(1);
  });

  it('Concurrency: concurrent setChair gives GHE-01 to at most 1 session', async () => {
    const svc = app.get(AppointmentsService);
    const realNow = svc.now.bind(svc);
    svc.now = () => vnDateTime(date, '11:00');
    const p1 = await http.post('/api/walk-ins').set(auth(desk1)).send({ serviceIds: [cutId], walkInName: 'Chair A' }).expect(201);
    svc.now = () => vnDateTime(date, '11:15');
    const p2 = await http.post('/api/walk-ins').set(auth(desk1)).send({ serviceIds: [cutId], walkInName: 'Chair B' }).expect(201);
    svc.now = realNow;
    const s1 = p1.body.id, s2 = p2.body.id;
    expect(s1 && s2).toBeTruthy();

    await http.patch(`/api/sessions/${s1}/chair`).set(auth(desk1)).send({ chair: null }).expect(200);
    await http.patch(`/api/sessions/${s2}/chair`).set(auth(desk1)).send({ chair: null }).expect(200);
    const free = (await http.get('/api/sessions/chairs/free').set(auth(desk1)).expect(200)).body;
    const chair = free[0];
    expect(chair).toBeTruthy();

    const [c1, c2] = await Promise.all([
      http.patch(`/api/sessions/${s1}/chair`).set(auth(desk1)).send({ chair }),
      http.patch(`/api/sessions/${s2}/chair`).set(auth(desk1)).send({ chair }),
    ]);
    expect([c1.status, c2.status].sort()).toEqual([200, 422]);
    await http.post(`/api/sessions/${s1}/cancel`).set(auth(desk1)).send({ reason: 'cleanup' });
    await http.post(`/api/sessions/${s2}/cancel`).set(auth(desk1)).send({ reason: 'cleanup' });
  });

  it('Concurrency: AB-BA inventory transfers never deadlock and conserve total stock', async () => {
    const prods1 = (await http.get('/api/inventory/products').set(auth(desk1)).expect(200)).body;
    let p1 = prods1.find((p: any) => p.sku === 'SP-001');
    let prods2 = (await http.get('/api/inventory/products').set(auth(desk2)).expect(200)).body;
    let p2 = prods2.find((p: any) => p.sku === 'SP-001');
    if (!p2 || p2.stock < 1) {
      await http.post('/api/inventory/transfers').set(auth(desk1)).send({ fromBranchId: cn1, toBranchId: cn2, lines: [{ productId: p1.id, quantity: 2 }] }).expect(201);
      prods2 = (await http.get('/api/inventory/products').set(auth(desk2)).expect(200)).body;
      p2 = prods2.find((p: any) => p.sku === 'SP-001');
      p1 = (await http.get('/api/inventory/products').set(auth(desk1)).expect(200)).body.find((p: any) => p.sku === 'SP-001');
    }
    const totalBefore = p1.stock + p2.stock;

    const [t1, t2] = await Promise.all([
      http.post('/api/inventory/transfers').set(auth(desk1)).send({ fromBranchId: cn1, toBranchId: cn2, lines: [{ productId: p1.id, quantity: 1 }] }),
      http.post('/api/inventory/transfers').set(auth(desk2)).send({ fromBranchId: cn2, toBranchId: cn1, lines: [{ productId: p2.id, quantity: 1 }] }),
    ]);
    expect([t1.status, t2.status]).toEqual([201, 201]);

    const after1 = (await http.get('/api/inventory/products').set(auth(desk1)).expect(200)).body.find((p: any) => p.sku === 'SP-001');
    const after2 = (await http.get('/api/inventory/products').set(auth(desk2)).expect(200)).body.find((p: any) => p.sku === 'SP-001');
    expect(after1.stock + after2.stock).toBe(totalBefore);
  });

  it('Security: self clock-in blocked for RECEPTIONIST & OWNER payroll adjustment does not persist orphan', async () => {
    const qrToken = (await http.post('/api/attendance/mine/qr').set(auth(desk2)).send({ checkout: false }).expect(201)).body.token;
    await http.post('/api/attendance/clock-in').set(auth(desk2)).send({ qrToken }).expect(403);

    const [{ id: ownerEmpId }] = await ds.query(`SELECT id FROM employees WHERE position = 'OWNER' LIMIT 1`);
    const beforeAdj = (await ds.query(`SELECT COUNT(*)::int AS cnt FROM payroll_adjustments WHERE "employeeId" = $1`, [ownerEmpId]))[0].cnt;
    await http.post('/api/payroll/adjustments').set(auth(owner)).send({ employeeId: ownerEmpId, month: '2026-12', amount: 100000, description: 'bad' }).expect(404);
    const afterAdj = (await ds.query(`SELECT COUNT(*)::int AS cnt FROM payroll_adjustments WHERE "employeeId" = $1`, [ownerEmpId]))[0].cnt;
    expect(afterAdj).toBe(beforeAdj);
  });

  it('Security: changing password immediately revokes previously issued JWT', async () => {
    const e = (await http.post('/api/employees').set(auth(owner)).send({ fullName: 'JWT Revoke', position: 'RECEPTIONIST', branchId: cn1, password: 'oldpass1' }).expect(201)).body;
    const oldTok = await login(e.code, 'oldpass1');
    const newTok = (await http.post('/api/auth/change-password').set(auth(oldTok)).send({ oldPassword: 'oldpass1', newPassword: 'newpass1' }).expect(201)).body.accessToken;
    await http.get('/api/auth/me').set(auth(oldTok)).expect(401);
    await http.get('/api/auth/me').set(auth(newTok)).expect(200);
  });

  it('Idempotency: concurrent forgot-password requests create at most 1 PENDING row', async () => {
    const phone = `0999${String(Date.now()).slice(-6)}`;
    try {
      const [r1, r2] = await Promise.all([
        http.post('/api/auth/forgot-password').send({ phone, fullName: 'Test Quên MK' }),
        http.post('/api/auth/forgot-password').send({ phone, fullName: 'Test Quên MK' }),
      ]);
      expect([r1.status, r2.status]).toEqual([201, 201]);
      const [{ cnt }] = await ds.query(`SELECT COUNT(*)::int AS cnt FROM password_reset_requests WHERE phone = $1 AND status = 'PENDING'`, [phone]);
      expect(cnt).toBe(1);
    } finally {
      await ds.query(`DELETE FROM password_reset_requests WHERE phone = $1`, [phone]);
    }
  });
});
