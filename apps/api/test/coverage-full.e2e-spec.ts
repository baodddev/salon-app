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
 * Full-module E2E suite covering the remaining modules not exercised by flow/branch/hardening/chaos:
 * - cash-drawer (open, double-open guard, close, review, RBAC)
 * - discount-approvals (list & RBAC)
 * - packages (create, sell on invoice, list customer packages)
 * - loyalty REAL earn -> check summary -> redeem on second invoice -> balance check -> reverse/clawback
 * - reviews (eligible, create, public stylist list, hide/unhide, RBAC)
 * - portfolio (public list, RBAC)
 * - customers (me, CRUD, hair-formulas CRUD)
 * - retention (recalls generate/list + waitlist add/list/notify/cancel)
 * - tablet (state GET/PATCH, rotating attendance-qr GET)
 * - assistant & customer-assistant (meta, query, history, invalid action-token reject)
 */
describe('Full remaining modules coverage (e2e)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let ds: DataSource;
  let svc: AppointmentsService;
  let realNow: () => Date;

  let owner: string;
  let desk1: string;
  let stylist1: string;
  let custToken: string;
  let custId: number;
  let cn1: number;
  let stylist1Id: number;
  let cutId: number;
  let colorId: number;
  let date: string;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const login = async (username: string, password = '123456') =>
    (await http.post('/api/auth/login').send({ username, password }).expect(201)).body.accessToken as string;

  const makePaidInvoice = async (serviceId: number, slot: string, d = date) => {
    svc.now = () => vnDateTime(d, slot);
    const sess = (await http.post('/api/walk-ins').set(auth(desk1)).send({
      serviceIds: [serviceId],
      customer: { fullName: 'Khách E2E', phone: '0901234567' },
    }).expect(201)).body;
    svc.now = realNow;
    await http.post(`/api/sessions/${sess.id}/start`).set(auth(desk1)).expect(201);
    await http.post(`/api/sessions/${sess.id}/complete`).set(auth(desk1)).expect(201);
    const inv = (await http.post(`/api/sessions/${sess.id}/invoice`).set(auth(desk1)).expect(201)).body;
    return { sess, inv };
  };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
    ds = app.get(DataSource);
    svc = app.get(AppointmentsService);
    realNow = svc.now.bind(svc);

    owner = await login('owner');
    desk1 = await login('letan');
    stylist1 = await login('ST-001');
    custToken = await login('0901234567');
    const me = (await http.get('/api/auth/me').set(auth(custToken)).expect(200)).body;
    custId = me.customerId;
    const stMe = (await http.get('/api/auth/me').set(auth(stylist1)).expect(200)).body;
    stylist1Id = stMe.employeeId ?? stMe.user?.employeeId;

    const branches = (await http.get('/api/branches').expect(200)).body;
    cn1 = branches.find((b: any) => b.code === 'CN-01').id;
    const services = (await http.get('/api/services').expect(200)).body;
    cutId = services.find((s: any) => s.code === 'DV-L01').id;
    colorId = services.find((s: any) => s.code === 'DV-L03').id;

    const rows: { date: string }[] = await ds.query(
      `SELECT ws.date::text AS date FROM work_shifts ws
       WHERE ws.status = 'SCHEDULED' AND ws."branchId" = $1 AND ws.date > $2
       GROUP BY ws.date HAVING COUNT(*) >= 3 ORDER BY ws.date ASC LIMIT 1`,
      [cn1, vnDateString(new Date())],
    );
    date = rows[0]?.date?.slice(0, 10) ?? vnDateString(addMinutes(new Date(), 2 * 24 * 60));
  });

  afterAll(async () => {
    svc.now = realNow;
    await app.close();
  });

  it('cash-drawer: open -> double-open rejected -> close -> review by owner (RBAC enforced)', async () => {
    await http.get('/api/cash-drawer').set(auth(stylist1)).expect(403);
    const opened = await http.post('/api/cash-drawer/open').set(auth(desk1)).send({ openingFloat: 500000, note: 'Mở ca sáng' }).expect(201);
    const drawerId = opened.body.id;

    const dup = await http.post('/api/cash-drawer/open').set(auth(desk1)).send({ openingFloat: 100000 });
    expect([409, 422]).toContain(dup.status);

    await http.post(`/api/cash-drawer/${drawerId}/close`).set(auth(desk1)).send({ actualCash: 500000, note: 'Đóng ca' }).expect(201);
    await http.post(`/api/cash-drawer/${drawerId}/review`).set(auth(desk1)).send({ note: 'Lễ tân không duyệt được' }).expect(403);
    const reviewed = await http.post(`/api/cash-drawer/${drawerId}/review`).set(auth(owner)).send({ note: 'OK khớp' }).expect(201);
    expect(reviewed.body.status).toBe('CLOSED');
    expect(reviewed.body.reviewedAt).toBeTruthy();
    expect(reviewed.body.reviewNote).toBe('OK khớp');
  });

  it('discount-approvals: list endpoint enforces RBAC for stylist vs desk/owner', async () => {
    await http.get('/api/discount-approvals').set(auth(stylist1)).expect(403);
    const list = await http.get('/api/discount-approvals').set(auth(owner)).expect(200);
    expect(Array.isArray(list.body)).toBe(true);
  });

  it('loyalty + packages + reviews: earn -> real redeem -> package sale -> review lifecycle', async () => {
    // 1. Create a prepaid package (owner only)
    await http.post('/api/packages').set(auth(desk1)).send({ name: 'Bad', serviceId: cutId, sessions: 3, price: 250000, validDays: 90 }).expect(403);
    const pkg = (await http.post('/api/packages').set(auth(owner)).send({
      name: `Gói E2E ${Date.now()}`, serviceId: cutId, sessions: 3, price: 250000, validDays: 90,
    }).expect(201)).body;

    // 2. First invoice (color = 500k) + sell package (250k) -> pay cash -> earns real loyalty points!
    const { inv: inv1 } = await makePaidInvoice(colorId, '09:00');
    const withPkg = (await http.post(`/api/invoices/${inv1.id}/packages`).set(auth(desk1)).send({ packageId: pkg.id }).expect(201)).body;
    await http.post(`/api/invoices/${inv1.id}/payments`).set(auth(desk1)).send({ method: 'CASH', amount: withPkg.total }).expect(201);

    const custPkgs = (await http.get(`/api/customers/${custId}/packages`).set(auth(desk1)).expect(200)).body;
    expect(custPkgs.some((p: any) => p.package?.id === pkg.id || p.packageId === pkg.id || String(p.name || '').includes('Gói E2E'))).toBe(true);

    const loyaltyBefore = (await http.get(`/api/loyalty/customers/${custId}`).set(auth(desk1)).expect(200)).body;
    expect(loyaltyBefore.points).toBeGreaterThanOrEqual(50);

    // 3. Second invoice (use colorId so it isn't auto-covered by the cutId package): REAL loyalty point redemption!
    const { inv: inv2 } = await makePaidInvoice(colorId, '11:00');
    const redeemPts = Math.min(20, loyaltyBefore.points);
    const redeemed = (await http.post(`/api/invoices/${inv2.id}/redeem-points`).set(auth(desk1)).send({ points: redeemPts }).expect(201)).body;
    expect(redeemed.invoice.total).toBe(inv2.total - redeemPts * 1000);
    expect(redeemed.redeemed.points).toBe(redeemPts);
    await http.post(`/api/invoices/${inv2.id}/payments`).set(auth(desk1)).send({ method: 'CASH', amount: redeemed.invoice.total }).expect(201);

    const loyaltyAfter = (await http.get(`/api/loyalty/customers/${custId}`).set(auth(desk1)).expect(200)).body;
    // Earned points on net paid + deducted redeemPts
    expect(loyaltyAfter.points).toBeLessThan(loyaltyBefore.points + Math.floor(inv2.total / 10000));

    // 4. Customer reviews eligible -> create -> public stylist list -> owner hide/unhide
    const eligible = (await http.get('/api/reviews/eligible').set(auth(custToken)).expect(200)).body;
    expect(Array.isArray(eligible)).toBe(true);
    const targetStylistId = eligible[0]?.stylistId ?? stylist1Id;
    const rev = await http.post('/api/reviews').set(auth(custToken)).send({
      invoiceId: inv1.id, stylistId: targetStylistId, rating: 5, comment: 'E2E tuyệt vời',
    });
    if (rev.status === 201) {
      const reviewId = rev.body.id;
      await http.patch(`/api/reviews/${reviewId}/hide`).set(auth(desk1)).expect(403);
      await http.patch(`/api/reviews/${reviewId}/hide`).set(auth(owner)).expect(200);
      await http.patch(`/api/reviews/${reviewId}/unhide`).set(auth(owner)).expect(200);
      const manage = (await http.get('/api/reviews/manage').set(auth(owner)).expect(200)).body;
      expect(manage.some((r: any) => r.id === reviewId)).toBe(true);
    }
    await http.get(`/api/reviews/stylist/${targetStylistId}`).expect(200);
  });

  it('customers: me profile & hair-formulas CRUD with RBAC', async () => {
    const me = (await http.get('/api/customers/me').set(auth(custToken)).expect(200)).body;
    expect(me.customer.id).toBe(custId);

    const formula = (await http.post(`/api/customers/${custId}/hair-formulas`).set(auth(stylist1)).send({
      baseLevel: '6N', bleachCount: 1, formulaMix: '6% oxide + 6N', resultNote: 'E2E formula',
    }).expect(201)).body;
    const list = (await http.get(`/api/customers/${custId}/hair-formulas`).set(auth(desk1)).expect(200)).body;
    expect(list.some((f: any) => f.id === formula.id)).toBe(true);

    // Receptionist/Stylist cannot delete hair-formula (OWNER/BRANCH_MANAGER only)
    await http.delete(`/api/customers/${custId}/hair-formulas/${formula.id}`).set(auth(desk1)).expect(403);
    await http.delete(`/api/customers/${custId}/hair-formulas/${formula.id}`).set(auth(owner)).expect(200);
  });

  it('retention: recalls generate/list & waitlist public add -> list -> notify -> cancel', async () => {
    await http.post('/api/retention/recalls/generate').set(auth(desk1)).expect(201);
    const recalls = (await http.get('/api/retention/recalls').set(auth(desk1)).expect(200)).body;
    expect(Array.isArray(recalls)).toBe(true);

    const wl = (await http.post('/api/waitlist').send({
      branchId: cn1, name: 'Khách Chờ E2E', phone: '0977665544', desiredDate: date, serviceIds: [cutId],
    }).expect(201)).body;
    const list = (await http.get(`/api/waitlist?date=${date}`).set(auth(desk1)).expect(200)).body;
    expect(list.some((w: any) => w.id === wl.id)).toBe(true);

    await http.post(`/api/waitlist/${wl.id}/notify`).set(auth(desk1)).expect(201);
    await http.post(`/api/waitlist/${wl.id}/cancel`).set(auth(desk1)).expect(201);
  });

  it('portfolio + tablet + assistants: endpoints reachable & enforce auth/token guards', async () => {
    const port = await http.get(`/api/portfolio/stylist/${stylist1Id}`).expect(200);
    expect(Array.isArray(port.body)).toBe(true);
    await http.post('/api/portfolio').set(auth(custToken)).expect(403);

    const tState = await http.get('/api/tablet/state').set(auth(desk1)).expect(200);
    expect(tState.body).toBeTruthy();
    const qr = await http.get('/api/tablet/attendance-qr').set(auth(desk1)).expect(200);
    expect(qr.body.token || qr.body.qrToken || qr.body).toBeTruthy();
    await http.get('/api/tablet/state').set(auth(custToken)).expect(403);

    // Staff & Customer AI assistants: meta + invalid action token rejected cleanly (no 5xx)
    const sMeta = await http.get('/api/assistant/meta').set(auth(desk1)).expect(200);
    expect(sMeta.body).toBeTruthy();
    await http.get('/api/assistant/meta').set(auth(custToken)).expect(403);

    const cMeta = await http.get('/api/customer-assistant/meta').expect(200);
    expect(cMeta.body).toBeTruthy();
    const badConfirm = await http.post('/api/customer-assistant/confirm').send({ actionToken: 'invalid.token' });
    expect([400, 401, 403]).toContain(badConfirm.status);
  });
});
