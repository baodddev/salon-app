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
 * Deterministic PRNG (mulberry32). Set CHAOS_SEED=<number> to replay any exact random sequence.
 */
function createRng(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    chance: (p: number) => next() < p,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(arr: readonly T[]): T => arr[Math.floor(next() * arr.length)],
    shuffle: <T>(arr: T[]): T[] => {
      const out = arr.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

type Rng = ReturnType<typeof createRng>;

const BASE_SEEDS = process.env.CHAOS_SEED
  ? [Number(process.env.CHAOS_SEED)]
  : [20261226, 424242, 777999, 133701];

const JOURNEYS_PER_SEED = Number(process.env.CHAOS_JOURNEYS ?? 4);

/**
 * Randomized stateful E2E chaos suite:
 * Chains deposit booking -> pre-visit faults -> check-in / salon chaos -> billing / voucher / loyalty /
 * payment faults -> concurrency races -> cross-branch IDOR checks, asserting PostgreSQL invariants
 * after every single chain. Zero 500s allowed.
 */
describe('Randomized Deposit-to-Checkout Chaos (e2e)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let ds: DataSource;
  let svc: AppointmentsService;
  let realNow: () => Date;

  let owner: string;
  let desk1: string;
  let desk2: string;
  let stylist1: string;
  let cn1: number;
  let cn2: number;
  let cutId: number;
  let washId: number;
  let colorId: number;
  let treatmentId: number;
  let retailProductId: number;
  let branchDates: string[] = [];
  let seq = 0;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const nextPhone = (prefix: string) => {
    seq += 1;
    const tail = String((Date.now() % 10000) * 100 + (seq % 100)).padStart(6, '0').slice(-6);
    return `${prefix}${tail}`;
  };
  const login = async (username: string, password = '123456') =>
    (await http.post('/api/auth/login').send({ username, password }).expect(201)).body.accessToken as string;

  const staffAt = async (branchId: number, position: string, fullName: string) => {
    const e = (await http.post('/api/employees').set(auth(owner)).send({ fullName, position, branchId, password: 'tam1234' }).expect(201)).body;
    const first = await login(e.code, 'tam1234');
    return (await http.post('/api/auth/change-password').set(auth(first)).send({ oldPassword: 'tam1234', newPassword: 'moi1234' }).expect(201)).body.accessToken as string;
  };

  /** Assert global database invariants — any violation fails with the full replay seed & trace. */
  const assertGlobalInvariants = async (label: string, trace: string[]) => {
    const fail = (msg: string) => {
      throw new Error(`[INVARIANT VIOLATION] ${msg}\nContext: ${label}\nTrace:\n  - ${trace.join('\n  - ')}`);
    };

    // 1. No appointment is CANCELLED while still holding depositStatus = PAID
    const badDeposits: any[] = await ds.query(
      `SELECT id, code, status, "depositStatus" FROM appointments WHERE status = 'CANCELLED' AND "depositStatus" = 'PAID'`,
    );
    if (badDeposits.length > 0) fail(`CANCELLED + PAID deposit: ${JSON.stringify(badDeposits)}`);

    // 2. At most 1 active (non-CANCELLED) invoice per session
    const dupInvoices: any[] = await ds.query(
      `SELECT "sessionId", COUNT(*)::int AS cnt FROM invoices WHERE "sessionId" IS NOT NULL AND status <> 'CANCELLED' GROUP BY "sessionId" HAVING COUNT(*) > 1`,
    );
    if (dupInvoices.length > 0) fail(`Multiple active invoices for session: ${JSON.stringify(dupInvoices)}`);

    // 3. At most 1 DEPOSIT payment per invoice, and deposit credit <= appointment.depositAmount
    const dupDeposits: any[] = await ds.query(
      `SELECT "invoiceId", COUNT(*)::int AS cnt FROM payments WHERE method = 'DEPOSIT' GROUP BY "invoiceId" HAVING COUNT(*) > 1`,
    );
    if (dupDeposits.length > 0) fail(`Duplicate DEPOSIT payment on invoice: ${JSON.stringify(dupDeposits)}`);

    const overDeposit: any[] = await ds.query(
      `SELECT i.id AS "invoiceId", p.amount AS "depositPaid", a."depositAmount" AS "apptDeposit"
       FROM invoices i
       JOIN service_sessions s ON s.id = i."sessionId"
       JOIN appointments a ON a.id = s."appointmentId"
       JOIN payments p ON p."invoiceId" = i.id AND p.method = 'DEPOSIT'
       WHERE p.amount > a."depositAmount"`,
    );
    if (overDeposit.length > 0) fail(`Deposit credit exceeds appointment deposit: ${JSON.stringify(overDeposit)}`);

    // 4. Every PAID invoice has SUM(SUCCEEDED payments) == total
    const unbalanced: any[] = await ds.query(
      `SELECT i.id, i.total, COALESCE(SUM(p.amount), 0)::int AS paid
       FROM invoices i
       LEFT JOIN payments p ON p."invoiceId" = i.id AND p.status = 'SUCCEEDED'
       WHERE i.status = 'PAID'
       GROUP BY i.id, i.total
       HAVING COALESCE(SUM(p.amount), 0) <> i.total`,
    );
    if (unbalanced.length > 0) fail(`PAID invoice payment mismatch: ${JSON.stringify(unbalanced)}`);

    // 5. No product has negative stock
    const negStock: any[] = await ds.query(`SELECT id, sku, stock FROM products WHERE stock < 0`);
    if (negStock.length > 0) fail(`Negative product stock: ${JSON.stringify(negStock)}`);

    // 6. No two active sessions share the same chair in the same branch
    const sharedChair: any[] = await ds.query(
      `SELECT "branchId", chair, COUNT(*)::int AS cnt
       FROM service_sessions
       WHERE chair IS NOT NULL AND status IN ('OPEN', 'IN_SERVICE')
       GROUP BY "branchId", chair
       HAVING COUNT(*) > 1`,
    );
    if (sharedChair.length > 0) fail(`Chair double-booked across active sessions: ${JSON.stringify(sharedChair)}`);
  };

  /** Guard every HTTP call against unhandled 5xx crashes. */
  const expectNo5xx = (res: request.Response, step: string, trace: string[]) => {
    trace.push(`${step} -> ${res.status}${res.body?.rule ? ` (${res.body.rule})` : ''}`);
    if (res.status >= 500) {
      throw new Error(
        `[5XX CRASH] ${step} returned ${res.status}: ${JSON.stringify(res.body)}\nTrace:\n  - ${trace.join('\n  - ')}`,
      );
    }
    return res;
  };

  const runRandomJourney = async (seed: number, journeyIdx: number, dateStr: string, slotHour: string) => {
    const rng: Rng = createRng(seed * 1009 + journeyIdx * 97);
    const trace: string[] = [];
    const label = `seed=${seed} journey=${journeyIdx} date=${dateStr} slot=${slotHour}`;
    const phone = nextPhone('0965');

    // Always include a deposit-requiring combination for most journeys
    const requireDeposit = rng.chance(0.8);
    const serviceIds = requireDeposit
      ? rng.pick([[colorId], [colorId, washId]])
      : rng.pick([[cutId], [cutId, washId]]);

    // 1) Deposit booking (guest vs desk)
    const bookReq = http.post('/api/appointments').send({
      date: dateStr,
      time: slotHour,
      serviceIds,
      branchId: cn1,
      customer: { fullName: `Chaos ${seed}-${journeyIdx}`, phone },
    });
    if (rng.chance(0.4)) bookReq.set(auth(desk1));
    const booked = expectNo5xx(await bookReq, `book(${requireDeposit ? 'deposit' : 'normal'})`, trace);
    if (booked.status !== 201) {
      // Slot might be full due to earlier journey on same date — verify cleanly rejected, no crash
      await assertGlobalInvariants(label, trace);
      return;
    }

    const apptId = booked.body.id as number;
    const apptCode = booked.body.code as string;
    const needsDeposit = booked.body.depositStatus === 'REQUIRED';
    const startAt = vnDateTime(dateStr, slotHour);

    // 2) Pre-visit chaos: shuffle bad actions before deposit/check-in
    const preActions = rng.shuffle([
      'early-checkin',
      'confirm-before-deposit',
      'early-noshow',
      'deposit-qr',
      'mark-late',
      'double-deposit-race',
    ]);

    for (const act of preActions) {
      if (act === 'early-checkin' && rng.chance(0.6)) {
        svc.now = () => addMinutes(startAt, -24 * 60);
        const r = expectNo5xx(await http.post(`/api/appointments/${apptId}/check-in`).set(auth(desk1)), 'early-check-in', trace);
        svc.now = realNow;
        expect(r.status).toBe(422);
      } else if (act === 'confirm-before-deposit' && needsDeposit && rng.chance(0.7)) {
        const r = expectNo5xx(await http.post(`/api/appointments/${apptId}/confirm`).set(auth(desk1)), 'confirm-before-deposit', trace);
        expect([422, 201]).toContain(r.status);
      } else if (act === 'early-noshow' && rng.chance(0.6)) {
        svc.now = () => addMinutes(startAt, 5);
        const r = expectNo5xx(await http.post(`/api/appointments/${apptId}/no-show`).set(auth(desk1)), 'early-no-show', trace);
        svc.now = realNow;
        expect(r.status).toBe(422);
      } else if (act === 'deposit-qr' && needsDeposit && rng.chance(0.5)) {
        expectNo5xx(await http.get(`/api/deposit-qr/${apptCode}`), 'get-deposit-qr', trace);
      } else if (act === 'mark-late' && rng.chance(0.3)) {
        expectNo5xx(await http.post(`/api/appointments/${apptId}/late`).set(auth(desk1)), 'mark-late', trace);
      }
    }

    // 3) Branching fate: race deposit vs cancel, no-show after grace, OR proceed into salon
    const fateRoll = rng.next();
    if (needsDeposit && fateRoll < 0.22) {
      // Bad scenario: simultaneous deposit-paid + cancel + duplicate deposit-paid
      const results = await Promise.all([
        http.post(`/api/appointments/${apptId}/deposit-paid`).set(auth(desk1)),
        http.post(`/api/appointments/${apptId}/cancel`).set(auth(desk1)).send({ reason: 'chaos race', refundDeposit: rng.chance(0.5) }),
        http.post(`/api/appointments/${apptId}/deposit-paid`).set(auth(desk1)),
      ]);
      results.forEach((r, i) => expectNo5xx(r, `race-dep-cancel[${i}]`, trace));
      await assertGlobalInvariants(label, trace);
      return;
    }

    if (fateRoll >= 0.22 && fateRoll < 0.34) {
      // Bad scenario: customer no-shows past grace window (after paying deposit if required)
      if (needsDeposit) {
        expectNo5xx(await http.post(`/api/appointments/${apptId}/deposit-paid`).set(auth(desk1)), 'deposit-paid-before-noshow', trace);
      }
      svc.now = () => addMinutes(startAt, 20);
      const ns = expectNo5xx(await http.post(`/api/appointments/${apptId}/no-show`).set(auth(desk1)), 'no-show-after-grace', trace);
      svc.now = realNow;
      expect([201, 422]).toContain(ns.status);
      // Illegal follow-up: check-in after no-show must fail
      if (ns.status === 201) {
        svc.now = () => startAt;
        const bad = expectNo5xx(await http.post(`/api/appointments/${apptId}/check-in`).set(auth(desk1)), 'checkin-after-noshow', trace);
        svc.now = realNow;
        expect(bad.status).toBe(422);
      }
      await assertGlobalInvariants(label, trace);
      return;
    }

    // Pay deposit (sometimes twice concurrently to verify idempotency)
    if (needsDeposit) {
      const [d1, d2] = await Promise.all([
        http.post(`/api/appointments/${apptId}/deposit-paid`).set(auth(desk1)),
        http.post(`/api/appointments/${apptId}/deposit-paid`).set(auth(desk1)),
      ]);
      expectNo5xx(d1, 'deposit-paid-1', trace);
      expectNo5xx(d2, 'deposit-paid-2', trace);
      if (rng.chance(0.6)) {
        expectNo5xx(await http.post(`/api/appointments/${apptId}/confirm`).set(auth(desk1)), 'confirm', trace);
      }
    }

    // 4) Check-in & Enter Salon
    svc.now = () => startAt;
    const ci = expectNo5xx(await http.post(`/api/appointments/${apptId}/check-in`).set(auth(desk1)), 'check-in', trace);
    svc.now = realNow;
    if (ci.status !== 201) {
      await assertGlobalInvariants(label, trace);
      return;
    }
    const sessionId = ci.body.id as number;

    // Cross-branch IDOR attempt on session
    if (rng.chance(0.5)) {
      const idor = expectNo5xx(await http.get(`/api/sessions/${sessionId}`).set(auth(desk2)), 'idor-get-session', trace);
      expect(idor.status).toBe(403);
    }

    // Start session
    expectNo5xx(await http.post(`/api/sessions/${sessionId}/start`).set(auth(rng.chance(0.5) ? stylist1 : desk1)), 'session-start', trace);

    // Optional overrun during service
    if (rng.chance(0.4)) {
      expectNo5xx(await http.post(`/api/appointments/${apptId}/overrun`).set(auth(desk1)).send({ minutes: rng.int(10, 45), apply: rng.chance(0.5) }), 'overrun', trace);
    }

    // Stylist proposes extra service; try completing BEFORE confirmation (must hit BR-12!)
    if (rng.chance(0.7)) {
      const addRes = expectNo5xx(
        await http.post(`/api/sessions/${sessionId}/items`).set(auth(stylist1)).send({ serviceId: treatmentId }),
        'propose-extra-service',
        trace,
      );
      if (addRes.status === 201) {
        const proposed = (addRes.body.items ?? []).find((i: any) => i.status === 'PROPOSED');
        if (proposed) {
          const blocked = expectNo5xx(await http.post(`/api/sessions/${sessionId}/complete`).set(auth(stylist1)), 'complete-with-proposed-BR12', trace);
          expect(blocked.status).toBe(422);
          expect(blocked.body.rule).toBe('BR-12');

          if (rng.chance(0.65)) {
            expectNo5xx(
              await http.post(`/api/sessions/items/${proposed.id}/confirm`).set(auth(desk1)).send({ confirmationNote: 'Khách đồng ý chaos' }),
              'confirm-proposed',
              trace,
            );
          } else {
            expectNo5xx(
              await http.post(`/api/sessions/items/${proposed.id}/remove`).set(auth(desk1)).send({ reason: 'Khách từ chối chaos' }),
              'remove-proposed',
              trace,
            );
          }
        }
      }
    }

    // Optional bad scenario: cancel appointment while already checked-in (must be blocked!)
    if (rng.chance(0.4)) {
      const badCancel = expectNo5xx(
        await http.post(`/api/appointments/${apptId}/cancel`).set(auth(desk1)).send({ reason: 'illegal cancel after checkin' }),
        'cancel-after-checkin',
        trace,
      );
      expect(badCancel.status).toBe(422);
    }

    // Complete session (or cancel session in small fraction)
    if (rng.chance(0.12)) {
      expectNo5xx(
        await http.post(`/api/sessions/${sessionId}/cancel`).set(auth(desk1)).send({ reason: 'Khách bỏ giữa chừng' }),
        'cancel-session',
        trace,
      );
      await assertGlobalInvariants(label, trace);
      return;
    }

    expectNo5xx(await http.post(`/api/sessions/${sessionId}/complete`).set(auth(desk1)), 'session-complete', trace);

    // Optional reopen-then-recomplete loop
    if (rng.chance(0.3)) {
      const ro = expectNo5xx(await http.post(`/api/sessions/${sessionId}/reopen`).set(auth(desk1)), 'reopen-before-invoice', trace);
      if (ro.status === 201) {
        expectNo5xx(await http.post(`/api/sessions/${sessionId}/complete`).set(auth(desk1)), 'recomplete-after-reopen', trace);
      }
    }

    // 5) Concurrent double invoice creation (must yield 1 active invoice & 1 deposit credit!)
    const [inv1, inv2] = await Promise.all([
      http.post(`/api/sessions/${sessionId}/invoice`).set(auth(desk1)),
      http.post(`/api/sessions/${sessionId}/invoice`).set(auth(desk1)),
    ]);
    expectNo5xx(inv1, 'create-invoice-1', trace);
    expectNo5xx(inv2, 'create-invoice-2', trace);
    expect(inv1.status).toBe(201);
    expect(inv2.status).toBe(201);
    expect(inv1.body.id).toBe(inv2.body.id);
    const invId = inv1.body.id as number;

    // Cross-branch IDOR on invoice
    if (rng.chance(0.5)) {
      const idorInv = expectNo5xx(await http.get(`/api/invoices/${invId}`).set(auth(desk2)), 'idor-get-invoice', trace);
      expect(idorInv.status).toBe(403);
    }

    // 6) Billing mutations chaos (shuffled)
    let voucherCode: string | null = null;
    const billingOps = rng.shuffle(['product', 'bad-product-qty', 'adjustment', 'tip', 'voucher', 'bad-voucher', 'redeem-zero']);
    for (const op of billingOps) {
      if (op === 'product' && rng.chance(0.5)) {
        expectNo5xx(
          await http.post(`/api/invoices/${invId}/products`).set(auth(desk1)).send({ productId: retailProductId, quantity: 1 }),
          'add-product',
          trace,
        );
      } else if (op === 'bad-product-qty' && rng.chance(0.4)) {
        const r = expectNo5xx(
          await http.post(`/api/invoices/${invId}/products`).set(auth(desk1)).send({ productId: retailProductId, quantity: 9999 }),
          'add-product-overflow',
          trace,
        );
        expect([400, 422]).toContain(r.status);
      } else if (op === 'adjustment' && rng.chance(0.5)) {
        const amt = rng.pick([-50000, -10000, 20000, -99_000_000]);
        expectNo5xx(
          await http.post(`/api/invoices/${invId}/adjustments`).set(auth(desk1)).send({ description: `Chaos adj ${amt}`, amount: amt }),
          `adjust(${amt})`,
          trace,
        );
      } else if (op === 'tip' && rng.chance(0.4)) {
        expectNo5xx(
          await http.post(`/api/invoices/${invId}/tip`).set(auth(desk1)).send({ amount: rng.pick([0, 30000, 50000]) }),
          'set-tip',
          trace,
        );
      } else if (op === 'voucher' && rng.chance(0.45)) {
        const vCode = `CH-${seed % 10000}-${journeyIdx}-${seq}`;
        const vRes = expectNo5xx(
          await http.post('/api/vouchers').set(auth(owner)).send({
            code: vCode,
            value: rng.pick([50000, 100000, 2000000]),
            expiresOn: vnDateString(addMinutes(new Date(), 30 * 24 * 60)),
            note: 'chaos voucher',
          }),
          'issue-voucher',
          trace,
        );
        if (vRes.status === 201) {
          voucherCode = vCode;
          expectNo5xx(await http.post(`/api/invoices/${invId}/vouchers`).set(auth(desk1)).send({ code: vCode }), 'apply-voucher', trace);
          // Re-apply same voucher (must fail / be rejected!)
          const dupV = expectNo5xx(await http.post(`/api/invoices/${invId}/vouchers`).set(auth(desk1)).send({ code: vCode }), 'double-apply-voucher', trace);
          expect([400, 409, 422]).toContain(dupV.status);
        }
      } else if (op === 'bad-voucher' && rng.chance(0.35)) {
        const r = expectNo5xx(await http.post(`/api/invoices/${invId}/vouchers`).set(auth(desk1)).send({ code: 'NONEXISTENT-999' }), 'bad-voucher', trace);
        expect([400, 404, 422]).toContain(r.status);
      } else if (op === 'redeem-zero' && rng.chance(0.35)) {
        const r = expectNo5xx(await http.post(`/api/invoices/${invId}/redeem-points`).set(auth(desk1)).send({ points: 999999 }), 'redeem-over-balance', trace);
        expect([400, 422]).toContain(r.status);
      }
    }

    // Re-read authoritative remaining amount from DB/API
    const invNow = expectNo5xx(await http.get(`/api/invoices/${invId}`).set(auth(desk1)), 'get-invoice', trace).body;
    const paidRows: { paid: number }[] = await ds.query(
      `SELECT COALESCE(SUM(amount), 0)::int AS paid FROM payments WHERE "invoiceId" = $1 AND status = 'SUCCEEDED'`,
      [invId],
    );
    let remaining = invNow.total - paidRows[0].paid;

    // 7) Payment chaos: overpay, pending transfer + duplicate ref + fail + retry + split pay
    if (remaining > 0) {
      // Overpayment must always be rejected
      const over = expectNo5xx(
        await http.post(`/api/invoices/${invId}/payments`).set(auth(desk1)).send({ method: 'CASH', amount: remaining + 1 }),
        'overpay',
        trace,
      );
      expect(over.status).toBe(422);

      // Bad scenario: pending TRANSFER + duplicate reference (BR-15) + fail + retry
      if (rng.chance(0.6)) {
        const part = remaining > 20000 ? Math.floor(remaining / 2) : remaining;
        const ref = `FT-CHAOS-${seed}-${journeyIdx}-${seq}`;
        const p1 = expectNo5xx(
          await http.post(`/api/invoices/${invId}/payments`).set(auth(desk1)).send({ method: 'TRANSFER', amount: part, reference: ref }),
          'transfer-pending',
          trace,
        );
        if (p1.status === 201 && p1.body.payment?.id) {
          const dup = expectNo5xx(
            await http.post(`/api/invoices/${invId}/payments`).set(auth(desk1)).send({ method: 'TRANSFER', amount: part, reference: ref }),
            'transfer-duplicate-ref',
            trace,
          );
          if (dup.status === 201) expect(dup.body.duplicate).toBe(true);

          const succeedFirst = rng.chance(0.5);
          const resolved = expectNo5xx(
            await http.post(`/api/payments/${p1.body.payment.id}/resolve`).set(auth(desk1)).send({ success: succeedFirst }),
            `resolve-transfer(${succeedFirst})`,
            trace,
          );
          expect(resolved.status).toBe(201);
          if (succeedFirst) remaining -= part;
        }
      }

      // Pay remaining (or cancel invoice in small % of chaos journeys)
      if (remaining > 0 && rng.chance(0.15)) {
        expectNo5xx(
          await http.post(`/api/invoices/${invId}/cancel`).set(auth(desk1)).send({ reason: 'chaos cancel invoice', refund: true }),
          'cancel-invoice',
          trace,
        );
      } else if (remaining > 0) {
        if (remaining > 20000 && rng.chance(0.4)) {
          const first = Math.floor(remaining / 2);
          const second = remaining - first;
          expectNo5xx(await http.post(`/api/invoices/${invId}/payments`).set(auth(desk1)).send({ method: 'CASH', amount: first }), 'split-cash-1', trace);
          expectNo5xx(await http.post(`/api/invoices/${invId}/payments`).set(auth(desk1)).send({ method: 'CASH', amount: second }), 'split-cash-2', trace);
        } else {
          expectNo5xx(await http.post(`/api/invoices/${invId}/payments`).set(auth(desk1)).send({ method: 'CASH', amount: remaining }), 'pay-remaining-cash', trace);
        }
      }
    }

    // Attempt canceling an already-applied voucher (must stay protected if linked to invoice)
    if (voucherCode && rng.chance(0.3)) {
      const vRow: { id: number }[] = await ds.query(`SELECT id FROM vouchers WHERE code = $1`, [voucherCode]);
      if (vRow[0]) {
        const cv = expectNo5xx(await http.patch(`/api/vouchers/${vRow[0].id}/cancel`).set(auth(owner)), 'cancel-used-voucher', trace);
        expect([200, 422]).toContain(cv.status);
      }
    }

    // 8) Assert every PostgreSQL invariant holds after the entire chained storm
    await assertGlobalInvariants(label, trace);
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
    const branches = (await http.get('/api/branches').expect(200)).body;
    cn1 = branches.find((b: any) => b.code === 'CN-01').id;
    cn2 = branches.find((b: any) => b.code === 'CN-02').id;
    desk2 = await staffAt(cn2, 'RECEPTIONIST', 'Lễ tân Chaos CN2');

    const services = (await http.get('/api/services').expect(200)).body;
    cutId = services.find((s: any) => s.code === 'DV-L01').id;
    washId = services.find((s: any) => s.code === 'DV-L02').id;
    colorId = services.find((s: any) => s.code === 'DV-L03').id;
    treatmentId = services.find((s: any) => s.code === 'DV-L08').id;

    const prods = (await http.get('/api/inventory/products?kind=RETAIL').set(auth(desk1)).expect(200)).body;
    retailProductId = prods.find((p: any) => p.sku === 'SP-001').id;
    // Ensure plenty of retail stock for randomized journeys
    await ds.query(`UPDATE products SET stock = GREATEST(stock, 200) WHERE id = $1`, [retailProductId]);

    const rows: { date: string }[] = await ds.query(
      `SELECT ws.date::text AS date FROM work_shifts ws
       WHERE ws.status = 'SCHEDULED' AND ws."branchId" = $1 AND ws.date > $2
       GROUP BY ws.date HAVING COUNT(*) >= 3
       ORDER BY ws.date ASC LIMIT 20`,
      [cn1, vnDateString(new Date())],
    );
    branchDates = rows.map((r) => r.date.slice(0, 10));
    expect(branchDates.length).toBeGreaterThanOrEqual(4);
  });

  afterAll(async () => {
    svc.now = realNow;
    await app.close();
  });

  for (const seed of BASE_SEEDS) {
    it(`chaos matrix passes all invariants for seed=${seed} (${JOURNEYS_PER_SEED} chained journeys)`, async () => {
      const slots = ['08:30', '10:30', '13:00', '15:00'];
      for (let j = 0; j < JOURNEYS_PER_SEED; j++) {
        const dateStr = branchDates[(BASE_SEEDS.indexOf(seed) * JOURNEYS_PER_SEED + j) % branchDates.length];
        const slot = slots[j % slots.length];
        await runRandomJourney(seed, j, dateStr, slot);
      }
    }, 60000);
  }
});
