import 'reflect-metadata';
import 'dotenv/config';
import * as bcrypt from 'bcryptjs';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { AppointmentsService } from '../appointments/appointments.service';
import { BranchesService } from '../branches/branches.module';
import { ClosedDay } from '../appointments/appointment.entities';
import { SessionsService } from '../sessions/sessions.module';
import { BillingService } from '../billing/billing.service';
import { InventoryService } from '../inventory/inventory.module';
import { entityRef } from '../common/value-objects';
import { Invoice, Promotion } from '../billing/billing.entities';
import { UserAccount } from '../auth/user-account.entity';
import { SalonService } from '../catalog/service.entity';
import { Customer } from '../customers/customer.entity';
import { Employee, LeaveRequest, PayrollAdjustment, WorkShift } from '../employees/employee.entities';
import { Product, ServiceMaterial } from '../inventory/inventory.entities';
import { Complaint, ComplaintHistory, Consultation, ExpenseRecord, MaintenanceRecord, Equipment } from '../operations/operations.entities';
import { AuthUser } from '../common/auth.decorators';
import { BusinessRuleError } from '../common/business.error';
import { CodeService } from '../common/shared.services';
import { AppointmentStatus, ComplaintStatus, ConsultationResult, DepositStatus, EmployeePosition, InventoryTxType, LeaveRequestStatus, PromotionType, Role, ShiftStatus } from '../common/enums';
import { vnDateString, vnDateTime } from '../common/time';

/**
 * Lịch sử vận hành ~16 tuần (đến hôm qua) + lịch hẹn 7 ngày tới, để demo báo cáo/lương/hoa hồng.
 * Chạy qua chính các service (đặt lịch → check-in → phục vụ → hóa đơn → thanh toán) với đồng hồ giả,
 * nên hoa hồng, kho, cọc, khuyến mãi, lượt ghé đều đúng nghiệp vụ. Mốc createdAt/updatedAt được sửa lại sau mỗi bước.
 * Dùng: npm run seed:history (xóa sạch CSDL rồi tạo lại).
 */

const DAYS_BACK = 112;
const MIN = 60000;

// ---------------------------------------------------------------- Đồng hồ giả
const RealDate = Date;
let fake: number | null = null;
function installClock() {
  function FDate(this: unknown, ...a: any[]) {
    if (!new.target) return new RealDate(fake ?? RealDate.now()).toString();
    return a.length ? new (RealDate as any)(...a) : new RealDate(fake ?? RealDate.now());
  }
  FDate.prototype = RealDate.prototype;
  FDate.now = () => fake ?? RealDate.now();
  FDate.UTC = RealDate.UTC;
  FDate.parse = RealDate.parse;
  (globalThis as any).Date = FDate;
}

// ---------------------------------------------------------------- Ngẫu nhiên có hạt giống (chạy lại ra cùng dữ liệu)
let seedState = 20261027;
const rnd = () => {
  seedState = (seedState + 0x6d2b79f5) | 0;
  let t = Math.imul(seedState ^ (seedState >>> 15), 1 | seedState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const chance = (p: number) => rnd() < p;
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
function weighted<T>(items: readonly (readonly [T, number])[]): T {
  let r = rnd() * items.reduce((s, [, w]) => s + w, 0);
  for (const [x, w] of items) if ((r -= w) < 0) return x;
  return items[items.length - 1][0];
}
const shuffle = <T>(xs: T[]) => xs.map((x) => [rnd(), x] as const).sort((a, b) => a[0] - b[0]).map((p) => p[1]);

const addDays = (date: string, n: number) => new RealDate(new RealDate(date + 'T00:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10);
const dowOf = (date: string) => new RealDate(date + 'T00:00:00Z').getUTCDay();
const hhmm = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
const roundTo = (v: number, step: number) => Math.round(v / step) * step;

// ---------------------------------------------------------------- Dữ liệu mẫu
const LAST = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Vũ', 'Võ', 'Đặng', 'Bùi', 'Đỗ', 'Hồ', 'Ngô', 'Dương', 'Lý', 'Phan', 'Trịnh'];
const FEMALE = ['Thị Mai', 'Thu Hà', 'Ngọc Anh', 'Phương Linh', 'Khánh Vy', 'Bảo Trân', 'Minh Châu', 'Diệu Linh', 'Thanh Hằng', 'Hồng Nhung', 'Quỳnh Anh', 'Thùy Dương', 'Kim Ngân', 'Yến Nhi', 'Gia Hân', 'Tuyết Mai', 'Lan Hương', 'Ánh Tuyết', 'Mỹ Duyên', 'Trúc Quỳnh', 'Hoài An', 'Bích Ngọc', 'Cẩm Tú', 'Thảo Vy', 'Uyên Phương', 'Như Quỳnh', 'Hải Yến', 'Mai Phương'];
const MALE = ['Văn Hùng', 'Minh Quân', 'Đức Anh', 'Hoàng Nam', 'Quốc Bảo', 'Tuấn Anh', 'Gia Huy', 'Thành Đạt', 'Anh Khoa', 'Hữu Phước', 'Công Minh', 'Trọng Nghĩa', 'Bá Thành', 'Việt Dũng', 'Khôi Nguyên', 'Đình Long'];
const HAIR_NOTES = ['Tóc yếu, hay gãy ngọn — tránh tẩy nhiều.', 'Da đầu nhạy cảm, dùng thuốc không amoniac.', 'Công thức nhuộm lần trước: 6.1 + 7.0 (1:1), oxy 6%, 35 phút.', 'Thích layer dài, không cắt quá vai.', 'Tóc dày, sấy lâu; ưu tiên khung giờ buổi sáng.', 'Đã tẩy 2 lần, cần hair spa trước khi nhuộm.', 'Hay đi cùng bạn, đặt chung lịch.', 'Dị ứng mùi thuốc uốn, cần mở quạt.'];
const NOTES = ['Muốn giữ độ dài', 'Mang ảnh mẫu', 'Tóc yếu, nhờ tư vấn thêm', 'Đi cùng bạn', 'Cần xong trước 17h'];
const CANCEL_REASONS = ['Khách báo bận việc đột xuất', 'Khách đổi lịch sang tuần sau', 'Khách ốm', 'Khách đặt nhầm ngày'];

const BUNDLES_F = [
  [['DV-L01'], 22], [['DV-L02'], 6], [['DV-L01', 'DV-L02'], 16], [['DV-L03', 'DV-L02'], 11], [['DV-L03', 'DV-L01'], 4],
  [['DV-L04', 'DV-L03'], 3], [['DV-L05', 'DV-L02'], 6], [['DV-L06', 'DV-L02'], 5], [['DV-L07'], 4], [['DV-L08'], 11],
  [['DV-L08', 'DV-L02'], 4], [['DV-L01', 'DV-L08'], 3],
] as const;
const BUNDLES_M = [
  [['DV-S01'], 40], [['DV-S01', 'DV-S02'], 25], [['DV-S03'], 7], [['DV-S05'], 6], [['DV-S04', 'DV-S03'], 3],
  [['DV-S06'], 5], [['DV-S01', 'DV-S05'], 8], [['DV-S02'], 4],
] as const;
const WALKIN_F = [[['DV-L01'], 4], [['DV-L02'], 3], [['DV-L01', 'DV-L02'], 4], [['DV-L08'], 1]] as const;
const WALKIN_M = [[['DV-S01'], 6], [['DV-S01', 'DV-S02'], 4], [['DV-S02'], 1]] as const;
// Hệ số giá thực tế cho dịch vụ "từ ... đ" (độ dài, độ dày tóc, số lần tẩy)
const PRICE_FACTOR: Record<string, [number, number]> = { 'MÀU': [1, 2.4], 'HÓA CHẤT': [1, 1.8], 'TẠO KIỂU': [1, 2], 'HAIR SPA': [1, 1.5] };
const HOUR_W: [number, number][] = [[8, 1], [9, 2], [10, 3], [11, 3], [12, 2], [13, 2], [14, 2.5], [15, 3], [16, 3.5], [17, 3.5], [18, 2], [19, 0.5]];
const COST: Record<string, number> = { 'SP-001': 190000, 'SP-002': 180000, 'SP-003': 160000, 'SP-004': 120000, 'VT-001': 85000, 'VT-002': 90000, 'VT-003': 250000, 'VT-004': 400000 };
const MATERIALS: [string, string, number][] = [
  ['DV-L03', 'VT-001', 1], ['DV-L03', 'VT-002', 1], ['DV-S03', 'VT-001', 1], ['DV-S03', 'VT-002', 1],
  ['DV-L04', 'VT-002', 1], ['DV-S04', 'VT-002', 1], ['DV-L05', 'VT-003', 1], ['DV-L06', 'VT-003', 1],
];
const SALARY: Record<string, number> = { 'MASTER STYLIST': 6000000, 'SENIOR STYLIST': 5000000, STYLIST: 4500000, 'THỢ PHỤ': 4000000, 'LỄ TÂN': 6000000 };

type Cust = { id: number; fullName: string; phone: string; male: boolean; interval: number; nextDue: string; join: string; pref: number | null; user: AuthUser | null };
type Ev = { t: number; run: () => Promise<void> };

export async function runHistory() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const ds = app.get(DataSource);
  const m = ds.manager;
  const appts = app.get(AppointmentsService);
  const sessions = app.get(SessionsService, { strict: false });
  const billing = app.get(BillingService, { strict: false });
  const inventory = app.get(InventoryService, { strict: false });
  const codes = app.get(CodeService, { strict: false });
  const branches = app.get(BranchesService, { strict: false });
  const branch1 = await branches.defaultBranch(m);
  installClock();

  const today = vnDateString(new Date());
  const START = addDays(today, -DAYS_BACK);
  const yesterday = addDays(today, -1);
  const tables: string[] = (await ds.query(`SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'createdAt' AND table_name <> 'migrations'`)).map((r: any) => r.table_name);
  const sqlTime = (ms: number) => new RealDate(ms).toISOString();

  // Đặt lại mốc thời gian cho mọi dòng mới phát sinh kể từ t0 thành thời điểm giả `f`.
  const stamp = (t0: number, f: number) =>
    ds.query(tables.map((t) => `UPDATE "${t}" SET "createdAt" = CASE WHEN "createdAt" >= '${sqlTime(t0 - 200)}' THEN '${sqlTime(f)}' ELSE "createdAt" END, "updatedAt" = '${sqlTime(f)}' WHERE "updatedAt" >= '${sqlTime(t0 - 200)}'`).join(';'));
  async function exec<T>(at: number, fn: () => Promise<T>): Promise<T> {
    const t0 = RealDate.now();
    fake = at;
    try {
      const r = await fn();
      fake = null;
      await stamp(t0, at);
      return r;
    } finally {
      fake = null;
    }
  }

  // ---------------------------------------------------------------- Tài khoản, nhân sự
  await ds.query(tables.map((t) => `UPDATE "${t}" SET "createdAt" = '${sqlTime(vnDateTime(addDays(START, -1), '08:00').getTime())}', "updatedAt" = '${sqlTime(vnDateTime(addDays(START, -1), '08:00').getTime())}'`).join(';'));
  const accounts = await m.find(UserAccount);
  const userOf = (a: UserAccount): AuthUser => ({ accountId: a.id, role: a.role, employeeId: a.employee?.id ?? null, customerId: a.customer?.id ?? null, branchId: a.employee?.branch?.id ?? null, name: a.employee?.fullName ?? a.customer?.fullName ?? a.username });
  const reception = userOf(accounts.find((a) => a.role === Role.RECEPTIONIST)!);
  const owner = userOf(accounts.find((a) => a.role === Role.OWNER)!);
  const byEmp = new Map(accounts.filter((a) => a.employee).map((a) => [a.employee!.id, userOf(a)]));
  const staff = await m.find(Employee, { relations: { skills: true } });
  const stylists = staff.filter((e) => e.position === EmployeePosition.STYLIST);
  const assistants = staff.filter((e) => e.position === EmployeePosition.ASSISTANT);
  const receptionEmp = staff.find((e) => e.position === EmployeePosition.RECEPTIONIST)!;
  for (const e of staff) if (e.position !== EmployeePosition.OWNER) await m.update(Employee, e.id, { baseSalary: SALARY[e.level ?? ''] ?? SALARY.STYLIST });
  const services = await m.find(SalonService);
  const svc = Object.fromEntries(services.map((s) => [s.code, s]));
  const svcId = (code: string) => svc[code].id;

  // Thiết bị: ngày mua + giá trị
  const eqCost: Record<string, [number, string]> = { GHE: [3500000, '2025-11-20'], GUONG: [1800000, '2025-11-20'], GIUONG: [8000000, '2025-11-25'], SAY: [1200000, '2025-12-01'], HAP: [15000000, '2025-12-05'], UON: [12000000, '2025-12-05'], XE: [900000, '2025-11-28'] };
  for (const e of await m.find(Equipment)) await m.update(Equipment, e.id, { cost: eqCost[e.kind][0], purchaseDate: eqCost[e.kind][1] });
  const hap2 = await m.findOneByOrFail(Equipment, { code: 'HAP-02' });
  await m.save(m.create(MaintenanceRecord, { equipment: hap2, date: addDays(today, -3), description: 'Hỏng bộ gia nhiệt, chờ linh kiện từ nhà cung cấp', cost: 0 }));

  // Định mức vật tư + khuyến mãi theo mùa
  for (const [sc, sku, quantity] of MATERIALS) await m.save(m.create(ServiceMaterial, { service: svc[sc], product: await m.findOneByOrFail(Product, { sku, branch: { id: branch1.id } }), quantity }));
  await m.save([
    m.create(Promotion, { name: 'Hè rực rỡ: giảm 15% nhóm màu', type: PromotionType.PERCENT, value: 15, memberOnly: false, serviceCategory: 'MÀU', startDate: addDays(START, 5), endDate: '2026-08-31', active: true }),
    m.create(Promotion, { name: 'Thu vàng: giảm 10% Hair Spa', type: PromotionType.PERCENT, value: 10, memberOnly: false, serviceCategory: 'HAIR SPA', startDate: '2026-10-01', endDate: '2026-11-30', active: true }),
  ]);

  // Ngày đóng cửa
  let clean = addDays(START, 40);
  while (dowOf(clean) !== 1) clean = addDays(clean, 1);
  const closed = new Map([['2026-09-02', 'Nghỉ lễ Quốc khánh 2/9'], [clean, 'Tổng vệ sinh, kiểm kê định kỳ']]);
  for (const [date, reason] of closed) if (date >= START && date <= yesterday) await m.save(m.create(ClosedDay, { date, reason, branch: branch1 }));

  // Ca làm việc quá khứ (cùng mẫu với seed: ca sáng nghỉ CN, ca chiều nghỉ T2) + lễ tân; vài ngày nghỉ phép đã duyệt
  const morning = [stylists[0], stylists[2], assistants[0]];
  const evening = [stylists[1], stylists[3], assistants[1]];
  const pastDates = Array.from({ length: DAYS_BACK }, (_, i) => addDays(START, i));
  const leaves = new Set<string>();
  while (leaves.size < 9) leaves.add(`${pick([...stylists, ...assistants]).id}|${pick(pastDates.slice(3, -3))}`);
  const shifts: WorkShift[] = [];
  for (const date of [...pastDates, ...Array.from({ length: 14 }, (_, i) => addDays(today, i))]) {
    const dow = dowOf(date);
    const past = date < today;
    const add = (e: Employee, from: string, to: string) => {
      const absent = past && leaves.has(`${e.id}|${date}`);
      shifts.push(m.create(WorkShift, { employee: e, branch: e.branch, date, startTime: from, endTime: to, status: absent ? ShiftStatus.ABSENT : ShiftStatus.SCHEDULED }));
    };
    if (past) {
      if (dow !== 0) morning.forEach((e) => add(e, '08:00', '17:00'));
      if (dow !== 1) evening.forEach((e) => add(e, '11:00', '20:00'));
    }
    if (dow !== 3) add(receptionEmp, '08:00', '20:00');
  }
  await m.save(shifts);
  for (const key of leaves) {
    const [id, date] = key.split('|');
    const emp = staff.find((e) => e.id === Number(id))!;
    if (!shifts.some((s) => s.employee.id === emp.id && s.date === date)) continue;
    await m.save(m.create(LeaveRequest, { employee: emp, date, fromTime: '08:00', toTime: '20:00', reason: pick(['Việc gia đình', 'Ốm, có giấy khám', 'Đi khám sức khỏe', 'Về quê']), status: LeaveRequestStatus.APPROVED, handledBy: 'Ngọc Hân', handledAt: vnDateTime(addDays(date, -3), '10:00'), handledNote: 'Đã duyệt, xếp lại lịch', createdAt: vnDateTime(addDays(date, -5), '09:00') } as any));
  }
  await m.save([
    m.create(LeaveRequest, { employee: stylists[3], date: addDays(today, 9), fromTime: '11:00', toTime: '15:00', reason: 'Đi làm giấy tờ', status: LeaveRequestStatus.PENDING } as any),
    m.create(LeaveRequest, { employee: assistants[1], date: addDays(today, 12), fromTime: '11:00', toTime: '20:00', reason: 'Việc gia đình', status: LeaveRequestStatus.PENDING } as any),
    m.create(LeaveRequest, { employee: stylists[1], date: addDays(today, -20), fromTime: '11:00', toTime: '20:00', reason: 'Đi du lịch', status: LeaveRequestStatus.REJECTED, handledBy: 'Ngọc Hân', handledAt: vnDateTime(addDays(today, -25), '10:00'), handledNote: 'Trùng cuối tuần đông khách' } as any),
  ]);

  // ---------------------------------------------------------------- Khách hàng
  const hash = await bcrypt.hash('123456', 10);
  const pool: Cust[] = [];
  const lan = await m.findOneByOrFail(Customer, { phone: '0901234567' });
  pool.push({ id: lan.id, fullName: lan.fullName, phone: lan.phone, male: false, interval: 28, nextDue: addDays(START, 3), join: START, pref: stylists[0].id, user: userOf((await m.findOneByOrFail(UserAccount, { username: lan.phone }))) });
  const phones = new Set<string>(['0901234567']);
  const names = new Set<string>(['Nguyễn Lan Phương']);
  let members = 0;
  for (let i = 0; i < 320; i++) {
    const male = chance(0.28);
    let fullName: string;
    do fullName = `${pick(LAST)} ${pick(male ? MALE : FEMALE)}`; while (names.has(fullName));
    names.add(fullName);
    let phone: string;
    do phone = pick(['090', '091', '093', '094', '097', '098', '035', '036', '077', '079']) + String(between(1000000, 9999999)); while (phones.has(phone));
    phones.add(phone);
    const join = i < 130 ? addDays(START, between(0, 12)) : addDays(START, between(0, DAYS_BACK - 6));
    const isMember = chance(0.3);
    const interval = male ? between(16, 38) : between(28, 70);
    const c = await m.save(m.create(Customer, {
      code: await codes.next('KH'), fullName, phone, isMember,
      memberSince: isMember ? vnDateTime(addDays(join, between(0, 20)), '11:00') : null,
      birthDate: chance(0.7) ? `${between(1976, 2005)}-${String(between(1, 12)).padStart(2, '0')}-${String(between(1, 28)).padStart(2, '0')}` : null,
      hairNotes: chance(0.3) ? pick(HAIR_NOTES) : null,
    }));
    await m.query(`UPDATE customers SET "createdAt" = $1, "updatedAt" = $1 WHERE id = $2`, [vnDateTime(join, '09:00'), c.id]);
    let user: AuthUser | null = null;
    if (isMember && members++ < 25) user = userOf(await m.save(m.create(UserAccount, { username: phone, passwordHash: hash, role: Role.CUSTOMER, customer: c })));
    pool.push({ id: c.id, fullName, phone, male, interval, join, nextDue: join > START ? join : addDays(START, between(0, interval)), pref: chance(0.35) ? pick(stylists).id : null, user });
  }

  // ---------------------------------------------------------------- Thống kê và lỗi nghiệp vụ gặp phải
  const stats = { booked: 0, done: 0, cancelled: 0, noShow: 0, walkIn: 0, unpaidDeposit: 0, skipped: 0 };
  const errors = new Map<string, number>();
  const note = (e: unknown) => {
    const msg = e instanceof BusinessRuleError ? `${(e as any).rule ?? ''} ${(e as Error).message}`.slice(0, 120) : String((e as Error)?.stack ?? e).slice(0, 300);
    if (!(e instanceof BusinessRuleError)) throw e;
    errors.set(msg, (errors.get(msg) ?? 0) + 1);
  };

  // ---------------------------------------------------------------- Một ngày vận hành
  let queue: Ev[] = [];
  const push = (t: number, run: () => Promise<void>) => { queue.push({ t, run }); queue.sort((a, b) => a.t - b.t); };

  async function settle(sessionId: number, at: number) {
    let inv = await billing.createFromSession(sessionId, reception);
    if (chance(0.22)) {
      try {
        const p = weighted([['SP-001', 4], ['SP-002', 3], ['SP-003', 3], ['SP-004', 3]] as const);
        // Chi nhánh chưa có dòng tồn cho SKU này thì không bán được (chưa nhập/chuyển hàng về).
        const retail = await m.findOne(Product, { where: { sku: p, branch: { id: inv.branch.id } } });
        if (retail) inv = await billing.addProduct(inv.id, retail.id, chance(0.2) ? 2 : 1, reception);
      } catch (e) { note(e); }
    }
    try {
      if (chance(0.04)) inv = await billing.addAdjustment(inv.id, { description: 'Giảm giá khách quen', amount: -pick([20000, 30000, 50000]) }, reception);
      else if (chance(0.02)) inv = await billing.addAdjustment(inv.id, { description: 'Phụ thu tóc dài/dày', amount: pick([50000, 100000]) }, reception);
    } catch (e) { note(e); }
    inv = await billing.submit(inv.id);
    const payUp = async (invoice: typeof inv, when: number) => {
      const due = invoice.total - invoice.paidAmount();
      if (due <= 0) return;
      const method = chance(0.5) ? 'CASH' : 'TRANSFER';
      const cash = (amount: number, mth: string) => billing.pay(invoice.id, { method: mth as any, amount, reference: mth === 'TRANSFER' ? `FT${vnDateString(new Date(when)).replace(/-/g, '')}${between(100000, 999999)}` : undefined, confirmed: true }, reception);
      if (due >= 200000 && chance(0.06)) {
        const first = roundTo(due / 2, 10000);
        await cash(first, 'CASH');
        await cash(due - first, 'TRANSFER');
      } else await cash(due, method);
    };
    await payUp(inv, at);
    if (chance(0.015)) {
      await billing.cancel(inv.id, 'Nhập nhầm dịch vụ, lập lại hóa đơn', owner, true);
      at += 6 * MIN;
      fake = at;
      const again = await billing.submit((await billing.createFromSession(sessionId, reception)).id);
      await payUp(again, at);
    }
  }

  /** Lên lịch cả chuỗi phục vụ sau lúc check-in `checkInAt`. */
  function scheduleService(sessionId: number, apptId: number, leadId: number, male: boolean, checkInAt: number) {
    const lead = byEmp.get(leadId)!;
    const leadEmp = staff.find((e) => e.id === leadId)!;
    const finish = (after: number) => push(after, async () => {
      const a = await appts.reload(apptId);
      const end = Math.max(a.endAt.getTime() + between(-4, 12) * MIN, after + 10 * MIN);
      push(end, () => exec(end, async () => { await sessions.complete(sessionId, lead); }).then(() => {
        const pay = end + between(3, 12) * MIN;
        push(pay, () => exec(pay, () => settle(sessionId, pay)));
      }));
    });
    const startT = checkInAt + between(2, 8) * MIN;
    push(startT, () => exec(startT, async () => {
      await sessions.start(sessionId, lead);
      for (const it of (await sessions.get(sessionId)).items) {
        const [lo, hi] = PRICE_FACTOR[it.service.category] ?? [1, 1];
        if (it.service.priceFrom) await m.query(`UPDATE service_session_items SET "agreedPrice" = $1 WHERE id = $2`, [roundTo(it.agreedPrice * (lo + rnd() * (hi - lo)), 10000), it.id]);
      }
    }).then(() => {
      if (!chance(0.12)) return finish(startT);
      // Phát sinh thêm dịch vụ giữa phiên (khách đồng ý tại quầy)
      const extra = services.filter((s) => ['GỘI SẤY', 'HAIR SPA'].includes(s.category) && s.audience === (male ? 'SHORT' : 'LONG') && leadEmp.skills.some((k) => k.id === s.id));
      const t = startT + between(12, 25) * MIN;
      if (!extra.length) return finish(startT);
      push(t, () => exec(t, async () => {
        try { await sessions.addItem(sessionId, { serviceId: pick(extra).id, leadId, confirmationNote: 'Khách đồng ý thêm dịch vụ, báo giá tại quầy' }, reception); } catch (e) { note(e); }
      }).then(() => finish(t)));
    }));
  }

  function checkInThenService(apptId: number, startAt: number, male: boolean, late: boolean) {
    const t = late ? startAt + between(6, 24) * MIN : startAt - between(0, 20) * MIN;
    push(t, () => exec(t, async () => {
      const s = await appts.checkIn(apptId, reception);
      stats.done++;
      scheduleService(s.id, apptId, s.items[0].lead()!.employee.id, male, t);
    }));
  }

  function pickTime(date: string) {
    const weekend = [0, 6].includes(dowOf(date));
    const hour = weighted(HOUR_W.map(([h, w]) => [h, weekend ? 1 + w / 2 : w] as const));
    return hhmm(hour * 60 + pick([0, 30]));
  }

  /** Chi nhánh nhận lịch: ~1/3 khách qua chi nhánh 2 để demo hai chi nhánh có lịch độc lập (SL-02). */
  const pickBranch = () => (chance(0.32) ? 2 : 1);

  async function bookOne(c: Cust, date: string, bookAt: number) {
    const ids = weighted((c.male ? BUNDLES_M : BUNDLES_F).map((b) => [b[0], b[1]] as const)).map(svcId);
    const branchId = pickBranch();
    for (let tries = 0; tries < 8; tries++) {
      const stylistId = c.pref && tries < 5 && chance(0.7) ? c.pref : null;
      const user = c.user && chance(0.55) ? c.user : chance(0.3) ? null : reception;
      try {
        return await exec(bookAt, () => appts.create({ date, time: pickTime(date), serviceIds: ids, stylistId, branchId, note: chance(0.2) ? pick(NOTES) : undefined, customer: { fullName: c.fullName, phone: c.phone } }, user));
      } catch (e) { note(e); }
    }
    return null;
  }

  async function simulateDay(date: string, progress: number) {
    queue = [];
    const dow = dowOf(date);
    const open = !closed.has(date);
    const target = [14, 9, 11, 11, 12, 15, 19][dow] * (0.9 + 0.4 * progress) * (0.8 + 0.4 * rnd());
    const bookAt = vnDateTime(addDays(date, -1), '12:00').getTime();
    if (open) {
      const due = shuffle(pool.filter((c) => c.join <= date && c.nextDue <= date)).slice(0, Math.round(target * 0.82));
      const extra = Math.round(target * 0.82) - due.length;
      const joined = pool.filter((c) => c.join <= date && !due.includes(c));
      const picks = [...due, ...shuffle(joined).slice(0, Math.max(0, extra))];
      for (const c of picks) {
        const a = await bookOne(c, date, bookAt);
        if (!a) { stats.skipped++; continue; }
        stats.booked++;
        c.nextDue = addDays(date, Math.max(7, Math.round(c.interval * (0.8 + rnd() * 0.45))));
        const start = a.startAt.getTime();
        const male = c.male;
        // Cọc
        if (a.depositStatus === DepositStatus.REQUIRED) {
          if (chance(0.12)) {
            stats.unpaidDeposit++;
            const t = vnDateTime(date, '07:00').getTime();
            push(t, () => exec(t, async () => { await appts.cancel(a.id, 'Quá 24 giờ chưa đặt cọc, hệ thống tự hủy', reception); }));
            continue;
          }
          await exec(bookAt + between(15, 300) * MIN, async () => { await appts.markDepositPaid(a.id, reception); });
        }
        if ((await appts.reload(a.id)).status === AppointmentStatus.BOOKED) await exec(bookAt + between(20, 360) * MIN, async () => { await appts.confirm(a.id, reception); });
        // Kết cục
        const outcome = weighted([['done', 0.83], ['cancel', 0.08], ['noshow', 0.06], ['lateCancel', 0.03]] as const);
        if (outcome === 'cancel' || outcome === 'lateCancel') {
          const hours = outcome === 'cancel' ? between(30, Math.max(31, Math.floor((start - bookAt) / MIN / 60) * 10 - 10)) / 10 : between(4, 14) / 10;
          const t = start - hours * 60 * MIN;
          push(t, () => exec(t, async () => { stats.cancelled++; await appts.cancel(a.id, pick(CANCEL_REASONS), reception); }));
        } else if (outcome === 'noshow') {
          const t = start + between(16, 40) * MIN;
          push(t, () => exec(t, async () => { stats.noShow++; await appts.noShow(a.id, reception); }));
        } else checkInThenService(a.id, start, male, chance(0.14));
      }
      // Khách vãng lai
      const walkIns = Math.round(target * 0.2) + ([0, 6].includes(dow) ? 1 : 0);
      for (let i = 0; i < walkIns; i++) {
        const t = vnDateTime(date, hhmm(between(9 * 60, 18 * 60 + 15))).getTime();
        const male = chance(0.4);
        push(t, async () => {
          const known = chance(0.5) ? pick(pool.filter((c) => c.join <= date && c.male === male)) : null;
          const guest = known ?? (chance(0.3) ? { fullName: `${pick(LAST)} ${pick(male ? MALE : FEMALE)}`, phone: '09' + between(10000000, 99999999) } : null);
          const ids = weighted((male ? WALKIN_M : WALKIN_F).map((b) => [b[0], b[1]] as const)).map(svcId);
          try {
            const s = await exec(t, () => appts.walkIn({ serviceIds: ids, branchId: pickBranch(), customer: guest ? { fullName: guest.fullName, phone: guest.phone } : undefined, walkInName: guest ? undefined : pick(['Khách chị Hoa', 'Khách anh Tuấn', 'Khách vãng lai', 'Bạn đi cùng khách']) }, reception));
            stats.walkIn++;
            stats.done++;
            scheduleService(s.id, s.appointment!.id, s.items[0].lead()!.employee.id, male, t);
          } catch (e) { note(e); }
        });
      }
    }
    // Cuối ngày: nhập hàng khi tồn thấp, hư hỏng, chi phí cố định và lương
    const closeAt = vnDateTime(date, '20:30').getTime();
    push(closeAt, () => exec(closeAt, () => endOfDay(date)));
    while (queue.length) {
      const ev = queue.shift()!;
      try { await ev.run(); } catch (e) { note(e); }
    }
  }

  async function endOfDay(date: string) {
    const day = Number(date.slice(8));
    const month = date.slice(5, 7) + '/' + date.slice(0, 4);
    const recorded = { recordedBy: { id: receptionEmp.id } as Employee, date, branch: branch1 };
    const expense = (category: string, amount: number, content: string) => m.save(m.create(ExpenseRecord, { ...recorded, category, amount, content }));
    // Kho
    const low = (await m.find(Product, { where: { branch: { id: branch1.id } } })).filter((p) => p.stock <= p.minStock && chance(0.85) && !(date > addDays(today, -6) && ['SP-004', 'VT-002'].includes(p.sku)));
    if (low.length) {
      const lines = low.map((p) => ({ productId: p.id, quantity: p.minStock * 3 + between(0, 3), unitCost: COST[p.sku] }));
      await inventory.receipt({ lines, note: 'Nhập hàng bổ sung' }, reception); // chi phí nhập hàng đã nằm trong báo cáo (purchases), không ghi trùng vào expenses
    }
    if (chance(0.015)) {
      const p = pick((await m.find(Product, { where: { branch: { id: branch1.id } } })).filter((x) => x.stock > 2));
      if (p) await inventory.movement({ productId: p.id, type: InventoryTxType.DAMAGE, quantity: 1, note: pick(['Chai vỡ khi vận chuyển', 'Hết hạn sử dụng', 'Bị đổ']) }, reception);
    }
    if (day === 28) {
      const p = pick(await m.find(Product, { where: { branch: { id: branch1.id } } }));
      await inventory.movement({ productId: p.id, type: InventoryTxType.ADJUSTMENT, quantity: pick([-1, 1]), note: 'Kiểm kê cuối tháng, chênh lệch sổ sách' }, owner);
    }
    // Chi phí cố định
    if (day === 1 || date === START) await expense('MẶT BẰNG', 12000000, `Tiền thuê mặt bằng tháng ${month}`);
    if (day === 5) await expense('ĐIỆN NƯỚC', roundTo(between(2600000, 3900000), 10000), `Tiền điện nước tháng ${month}`);
    if (day === 10) await expense('KHÁC', roundTo(between(1500000, 3000000), 10000), `Quảng cáo Facebook/Zalo tháng ${month}`);
    if (day === 15) {
      await expense('KHÁC', roundTo(between(300000, 800000), 10000), 'Văn phòng phẩm, nước uống khách');
      await expense('KHÁC', roundTo(between(400000, 700000), 10000), 'Giặt khăn, đồng phục');
    }
    if (day === 25) await payrollExtras(date);
    // Bảo trì thiết bị
    const maint = maintenance.get(date);
    if (maint) {
      const e = await m.findOneByOrFail(Equipment, { code: maint[0] });
      await m.save(m.create(MaintenanceRecord, { equipment: e, date, description: maint[1], cost: maint[2] }));
      await expense('SỬA CHỮA', maint[2], `Bảo trì ${e.code} ${e.name}: ${maint[1]}`);
    }
    // Tư vấn, khiếu nại
    if (consults.has(date)) await consultation(date);
    if (complaints.has(date)) await complaint(date);
  }

  async function payrollExtras(date: string) {
    const month = date.slice(0, 7);
    const adj = (e: Employee, amount: number, description: string) => m.save(m.create(PayrollAdjustment, { employee: e, month, amount, description, createdBy: 'Ngọc Hân' }));
    const top: { employeeId: number; total: string }[] = await m.query(
      `SELECT "employeeId", SUM(amount) AS total FROM commission_lines WHERE to_char("earnedAt" AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM') = $1 GROUP BY "employeeId" ORDER BY total DESC`, [month]);
    const rank = (e: Employee) => top.findIndex((t) => t.employeeId === e.id);
    for (const e of staff.filter((x) => x.position !== EmployeePosition.OWNER)) {
      await adj(e, e.position === EmployeePosition.ASSISTANT ? 500000 : 600000, 'Phụ cấp ăn trưa');
      if (e.position === EmployeePosition.STYLIST) await adj(e, 300000, 'Phụ cấp xăng xe');
      if (e.position !== EmployeePosition.RECEPTIONIST && rank(e) === 0 && e.position === EmployeePosition.STYLIST) await adj(e, 1500000, 'Thưởng doanh số tháng (top 1)');
      else if (e.position === EmployeePosition.STYLIST && rank(e) === 1) await adj(e, 800000, 'Thưởng doanh số tháng (top 2)');
      if (e.position === EmployeePosition.RECEPTIONIST && chance(0.5)) await adj(e, 500000, 'Thưởng chuyên cần');
      if (chance(0.18)) await adj(e, -pick([100000, 200000]), 'Phạt đi trễ');
      if (chance(0.12)) await adj(e, -pick([1000000, 2000000, 3000000]), 'Tạm ứng lương');
    }
  }

  async function consultation(date: string) {
    const c = pick(pool.filter((x) => x.join <= date));
    const consultant = pick(stylists);
    const needs = pick(['Muốn đổi màu tóc sang nâu lạnh', 'Muốn uốn xoăn nhẹ ngang vai', 'Tóc hư tổn muốn phục hồi', 'Muốn nhuộm balayage', 'Muốn duỗi mà vẫn giữ độ phồng', 'Cắt tóc ngắn đón thu']);
    await m.save(m.create(Consultation, {
      customer: { id: c.id } as Customer, consultant, needs,
      hairCondition: pick(['Tóc khô, chẻ ngọn', 'Đã tẩy 1 lần, hơi xơ', 'Tóc khỏe, dày', 'Tóc mảnh, dễ rối', null]),
      budget: pick([500000, 800000, 1200000, 2000000, null]),
      proposal: pick(['Hair spa 2 buổi trước khi nhuộm', 'Nhuộm màu cơ bản, dưỡng sau 2 tuần', 'Uốn lạnh kết hợp cắt tỉa layer', 'Tạo kiểu + dầu xả dưỡng ẩm tại nhà']),
      result: weighted([[ConsultationResult.ACCEPTED, 5], [ConsultationResult.FOLLOW_UP, 3], [ConsultationResult.DECLINED, 2]] as const),
    }));
  }

  async function complaint(date: string) {
    const rows: { id: number; customerId: number }[] = await m.query(`SELECT id, "customerId" FROM invoices WHERE status = 'PAID' AND "customerId" IS NOT NULL AND "paidAt" > $1 ORDER BY id DESC LIMIT 40`, [new Date(vnDateTime(date, '00:00').getTime() - 6 * 86400000)]);
    if (!rows.length) return;
    const inv = pick(rows);
    const [subject, content, resolution] = pick([
      ['Màu nhuộm lệch so với mẫu', 'Màu lên tối hơn ảnh khách mang theo, muốn chỉnh lại.', 'Chỉnh màu miễn phí trong 7 ngày, đã hẹn khách quay lại.'],
      ['Chờ lâu hơn giờ hẹn', 'Đến đúng giờ hẹn nhưng phải chờ gần 30 phút.', 'Xin lỗi khách, tặng voucher gội sấy cho lần sau.'],
      ['Tóc bị khô sau khi uốn', 'Về nhà thấy tóc xơ hơn trước.', 'Hair spa phục hồi miễn phí 1 buổi.'],
      ['Tính tiền chưa đúng', 'Khách cho rằng bị tính thêm dịch vụ chưa đồng ý.', 'Đối chiếu ghi chú xác nhận, hoàn chênh lệch 50.000 ₫.'],
    ]);
    const status = weighted([[ComplaintStatus.CLOSED, 4], [ComplaintStatus.RESOLVED, 2], [ComplaintStatus.IN_PROGRESS, 1]] as const);
    const history = [{ status: ComplaintStatus.RECEIVED, note: 'Tiếp nhận', actorName: reception.name }];
    history.push({ status: ComplaintStatus.IN_PROGRESS, note: 'Giao quản lý xử lý', actorName: owner.name });
    if (status === ComplaintStatus.RESOLVED || status === ComplaintStatus.CLOSED) history.push({ status: ComplaintStatus.RESOLVED, note: resolution, actorName: owner.name });
    if (status === ComplaintStatus.CLOSED) history.push({ status: ComplaintStatus.CLOSED, note: 'Khách hài lòng', actorName: reception.name });
    await m.save(m.create(Complaint, {
      code: await codes.next('PH', undefined, 3), subject, content, customer: entityRef<Customer>(inv.customerId), invoice: entityRef<Invoice>(inv.id),
      receivedBy: entityRef<Employee>(receptionEmp.id), assignee: entityRef<Employee>(staff.find((e) => e.position === EmployeePosition.OWNER)!.id),
      status, resolution: status === ComplaintStatus.IN_PROGRESS ? null : resolution,
      history: history.map((h) => m.create(ComplaintHistory, h)),
    }));
  }

  const spread = (n: number) => new Set(Array.from({ length: n }, () => pick(pastDates.slice(2))));
  const consults = spread(30);
  const complaints = spread(9);
  const maintenance = new Map<string, [string, string, number]>([
    [addDays(START, 20), ['GHE-03', 'Thay ty thủy lực ghế', 450000]],
    [addDays(START, 38), ['SAY-02', 'Thay dây điện máy sấy', 150000]],
    [addDays(START, 55), ['UON-01', 'Bảo dưỡng định kỳ máy uốn/duỗi', 800000]],
    [addDays(START, 74), ['GIUONG-02', 'Sửa vòi nước giường gội', 300000]],
    [addDays(START, 95), ['HAP-01', 'Thay gioăng và vệ sinh máy hấp', 600000]],
  ]);

  // ---------------------------------------------------------------- Chạy
  // Tồn kho đầu kỳ
  await exec(vnDateTime(addDays(START, -1), '18:00').getTime(), async () => {
    const all = await m.find(Product, { where: { branch: { id: branch1.id } } });
    await inventory.receipt({ lines: all.map((p) => ({ productId: p.id, quantity: p.minStock * 3, unitCost: COST[p.sku] })), note: 'Tồn kho đầu kỳ' }, owner);
  });
  for (let i = 0; i < DAYS_BACK; i++) {
    await simulateDay(pastDates[i], i / DAYS_BACK);
    if (i % 14 === 13) console.log(`  ... ${pastDates[i]}: ${JSON.stringify(stats)}`);
  }

  // Lịch hẹn 7 ngày tới (chưa tới giờ)
  for (let d = 0; d < 7; d++) {
    const date = addDays(today, d);
    for (const c of shuffle(pool.filter((x) => x.join <= today)).slice(0, d === 0 ? 3 : between(3, 6))) {
      try {
        const a = await appts.create({ date, time: pickTime(date), serviceIds: weighted((c.male ? BUNDLES_M : BUNDLES_F).map((b) => [b[0], b[1]] as const)).map(svcId), customer: { fullName: c.fullName, phone: c.phone } }, c.user && chance(0.4) ? c.user : reception);
        if (a.depositStatus === DepositStatus.REQUIRED && chance(0.7)) await appts.markDepositPaid(a.id, reception);
        if ((await appts.reload(a.id)).status === AppointmentStatus.BOOKED && a.depositStatus !== DepositStatus.REQUIRED && chance(0.7)) await appts.confirm(a.id, reception);
      } catch (e) { note(e); }
    }
  }

  // Kiểm kê hôm nay: vài mặt hàng xuống dưới mức tối thiểu để màn kho có cảnh báo
  for (const [sku, to, why] of [['SP-003', 4, 'Kiểm kê: bán chạy, còn ít hơn sổ sách'], ['VT-002', 3, 'Kiểm kê: hao hụt khi pha thuốc']] as const) {
    const p = await m.findOneByOrFail(Product, { sku, branch: { id: branch1.id } });
    await inventory.movement({ productId: p.id, type: InventoryTxType.ADJUSTMENT, quantity: to - p.stock, note: why }, owner);
  }

  // ---------------------------------------------------------------- Sửa mốc thời gian còn lại
  await m.query(`UPDATE appointments SET "createdAt" = CASE WHEN source = 'WALK_IN' THEN "startAt" - interval '2 minutes' ELSE "startAt" - ((random() * 6.5 + 0.6) * interval '1 day') END WHERE "startAt" < now()`);
  await m.query(`UPDATE appointments SET "createdAt" = now() - (random() * interval '4 days') WHERE "startAt" >= now()`);
  await m.query(`UPDATE appointments SET "remindedAt" = "startAt" - interval '24 hours' WHERE "startAt" < now() AND status NOT IN ('CANCELLED')`);
  await m.query(`UPDATE customers c SET "createdAt" = LEAST(c."createdAt", f.first - interval '1 hour') FROM (SELECT "customerId", MIN("createdAt") AS first FROM appointments GROUP BY "customerId") f WHERE f."customerId" = c.id`);
  await m.query('ANALYZE');

  const [{ invoices, revenue }] = await m.query(`SELECT COUNT(*)::int AS invoices, COALESCE(SUM(total), 0)::bigint AS revenue FROM invoices WHERE status = 'PAID'`);
  console.log(`Lịch sử ${START} → ${yesterday}: ${JSON.stringify(stats)}; ${invoices} hóa đơn đã thu, doanh thu ${Number(revenue).toLocaleString('vi-VN')} ₫`);
  if (errors.size) console.log('Các lần bị nghiệp vụ từ chối (bình thường với lịch kín/hết ca):\n' + [...errors].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `  ${v}× ${k}`).join('\n'));
  fake = null;
  await app.close();
}
