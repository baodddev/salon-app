import { BadRequestException, Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ApiTags } from '@nestjs/swagger';
import { DataSource } from 'typeorm';
import { AuthUser, CurrentUser, Roles } from '../common/auth.decorators';
import { branchScope } from '../common/branch-scope';
import { Role } from '../common/enums';
import { addMinutes, isValidVnDate, vnDateString, vnDayRange } from '../common/time';
import { prorateMonthlySalary } from '../billing/accounting-helpers';
import { detectStaffAnomalies, forecastStockDepletion } from '../assistant/salon-intelligence';

const n = (v: unknown) => Number(v ?? 0);

/**
 * Báo cáo & thống kê (mục 3.9, FR-20..22). Truy vấn SQL tổng hợp trực tiếp
 * vì dữ liệu chỉ vài chục nghìn bản ghi/năm (NFR-03).
 */
@Injectable()
export class ReportsService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  private range(from?: string, to?: string) {
    const today = vnDateString(new Date());
    const f = from ?? today.slice(0, 8) + '01';
    const t = to ?? today;
    if (!isValidVnDate(f) || !isValidVnDate(t)) throw new BadRequestException('Khoảng ngày không hợp lệ (YYYY-MM-DD)');
    if (f > t) throw new BadRequestException('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc');
    return { from: f, to: t, start: vnDayRange(f).from, end: vnDayRange(t).to };
  }

  /** `branchId` null = toàn hệ thống; có giá trị thì mọi số liệu chỉ tính trong chi nhánh đó (SL-08). */
  async summary(fromQ?: string, toQ?: string, branchId: number | null = null) {
    const { from, to, start, end } = this.range(fromQ, toQ);
    const b = branchId;
    const q = (sql: string, params: unknown[] = [start, end, b]) => this.ds.query(sql, params);

    const [rev] = await q(`SELECT COALESCE(SUM(total),0) revenue, COUNT(*) invoices, COALESCE(SUM("discountTotal"),0) discounts, COALESCE(SUM("tipAmount"),0) tips
                           FROM invoices WHERE status='PAID' AND "paidAt" >= $1 AND "paidAt" < $2 AND ($3::int IS NULL OR "branchId" = $3)`);
    const byDay = await q(`SELECT to_char("paidAt" AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM-DD') d, SUM(total) revenue, COUNT(*) invoices
                           FROM invoices WHERE status='PAID' AND "paidAt" >= $1 AND "paidAt" < $2 AND ($3::int IS NULL OR "branchId" = $3) GROUP BY 1 ORDER BY 1`);
    const byService = await q(`SELECT ii.description name, COUNT(*) count, SUM(ii."unitPrice"*ii.quantity - ii.discount) revenue
                               FROM invoice_items ii JOIN invoices i ON i.id = ii."invoiceId"
                               WHERE i.status='PAID' AND ii.type='SERVICE' AND i."paidAt" >= $1 AND i."paidAt" < $2 AND ($3::int IS NULL OR i."branchId" = $3)
                               GROUP BY 1 ORDER BY revenue DESC`);
    const byProduct = await q(`SELECT ii.description name, SUM(ii.quantity) count, SUM(ii."unitPrice"*ii.quantity - ii.discount) revenue
                               FROM invoice_items ii JOIN invoices i ON i.id = ii."invoiceId"
                               WHERE i.status='PAID' AND ii.type='PRODUCT' AND i."paidAt" >= $1 AND i."paidAt" < $2 AND ($3::int IS NULL OR i."branchId" = $3)
                               GROUP BY 1 ORDER BY revenue DESC`);
    const byEmployee = await q(`SELECT e.id, e.code, e."fullName", e.position,
                                  COALESCE(SUM(CASE WHEN c.amount > 0 OR c."baseAmount" > 0 THEN 1 WHEN c.amount < 0 OR c."baseAmount" < 0 THEN -1 ELSE 0 END) FILTER (WHERE c.role='LEAD_STYLIST'),0) "leadCount",
                                  COALESCE(SUM(CASE WHEN c.amount > 0 OR c."baseAmount" > 0 THEN 1 WHEN c.amount < 0 OR c."baseAmount" < 0 THEN -1 ELSE 0 END) FILTER (WHERE c.role='ASSISTANT'),0) "assistCount",
                                  COALESCE(SUM(c."baseAmount") FILTER (WHERE c.role='LEAD_STYLIST'),0) revenue,
                                  COALESCE(SUM(c.amount),0) commission
                                FROM commission_lines c JOIN employees e ON e.id = c."employeeId" JOIN invoices i ON i.id = c."invoiceId"
                                WHERE c."earnedAt" >= $1 AND c."earnedAt" < $2 AND ($3::int IS NULL OR i."branchId" = $3)
                                GROUP BY e.id ORDER BY revenue DESC`);
    const appts = await q(`SELECT status, source, COUNT(*) c FROM appointments WHERE "startAt" >= $1 AND "startAt" < $2 AND ($3::int IS NULL OR "branchId" = $3) GROUP BY status, source`);
    const busyHours = await q(`SELECT EXTRACT(HOUR FROM "startAt" AT TIME ZONE 'Asia/Ho_Chi_Minh')::int h, COUNT(*) c
                               FROM appointments WHERE status NOT IN ('CANCELLED','NO_SHOW') AND "startAt" >= $1 AND "startAt" < $2 AND ($3::int IS NULL OR "branchId" = $3)
                               GROUP BY 1 ORDER BY 1`);
    const [exp] = await q(`SELECT COALESCE(SUM(amount),0) total FROM expenses WHERE date >= $1 AND date <= $2 AND ($3::int IS NULL OR "branchId" = $3)`, [from, to, b]);
    // Tiền cọc bị giữ lại (khách bùng/hủy muộn) là thu nhập; hoa hồng và tiền nhập hàng là chi phí chưa nằm trong `expenses`.
    const [forfeit] = await q(`SELECT COALESCE(SUM("depositAmount"),0) total FROM appointments WHERE "depositStatus" = 'FORFEITED' AND COALESCE("forfeitedAt", "updatedAt") >= $1 AND COALESCE("forfeitedAt", "updatedAt") < $2 AND ($3::int IS NULL OR "branchId" = $3)`);
    const [comm] = await q(`SELECT COALESCE(SUM(c.amount),0) total FROM commission_lines c JOIN invoices i ON i.id = c."invoiceId" WHERE c."earnedAt" >= $1 AND c."earnedAt" < $2 AND ($3::int IS NULL OR i."branchId" = $3)`);
    const [purchase] = await q(`SELECT COALESCE(SUM(t.quantity * t."unitCost"),0) total FROM inventory_transactions t JOIN products p ON p.id = t."productId" WHERE t.type = 'RECEIPT' AND t."createdAt" >= $1 AND t."createdAt" < $2 AND ($3::int IS NULL OR p."branchId" = $3)`);
    // Giá vốn hàng đã bán/tiêu hao (COGS) thay cho tiền nhập kho; trừ lại hoàn kho khi hủy hóa đơn.
    const [cogsRow] = await q(
      `SELECT COALESCE(SUM(CASE
         WHEN t.type IN ('SALE', 'USAGE') THEN ABS(t.quantity) * t."unitCost"
         WHEN t.type = 'ADJUSTMENT' AND t.note LIKE 'Hoàn kho%' THEN -ABS(t.quantity) * t."unitCost"
         ELSE 0 END), 0) total
       FROM inventory_transactions t JOIN products p ON p.id = t."productId"
       WHERE t."createdAt" >= $1 AND t."createdAt" < $2 AND ($3::int IS NULL OR p."branchId" = $3)`,
    );
    // Lương cơ bản phân bổ theo ĐÚNG số ngày từng tháng lịch (28/29/30/31) trong kỳ.
    const [sal] = await this.ds.query(`SELECT COALESCE(SUM("baseSalary"),0) total FROM employees WHERE status <> 'INACTIVE' AND position <> 'OWNER' AND ($1::int IS NULL OR "branchId" = $1)`, [b]);
    const salaries = prorateMonthlySalary(n(sal.total), from, to);
    const [salAdj] = await this.ds.query(
      `SELECT COALESCE(SUM(a.amount),0) total FROM payroll_adjustments a JOIN employees e ON e.id = a."employeeId"
       WHERE a.month >= $1 AND a.month <= $2 AND ($3::int IS NULL OR e."branchId" = $3)`,
      [from.slice(0, 7), to.slice(0, 7), b],
    );
    const salaryAdjustments = n(salAdj.total);
    const cogs = Math.max(0, n(cogsRow.total));
    const lowStock = await this.ds.query(`SELECT id, sku, name, stock, "minStock", unit FROM products WHERE active AND stock <= "minStock" AND ($1::int IS NULL OR "branchId" = $1) ORDER BY stock`, [b]);
    const complaints = await this.ds.query(`SELECT status, COUNT(*) c FROM complaints WHERE ($1::int IS NULL OR "branchId" = $1) GROUP BY status`, [b]);
    const equipment = await this.ds.query(`SELECT id, code, name, status FROM equipment WHERE status IN ('MAINTENANCE','BROKEN') AND ($1::int IS NULL OR "branchId" = $1)`, [b]);

    const count = (pred: (r: any) => boolean) => appts.filter(pred).reduce((s: number, r: any) => s + n(r.c), 0);
    return {
      from, to,
      revenue: n(rev.revenue),
      invoices: n(rev.invoices),
      discounts: n(rev.discounts),
      tips: n(rev.tips),
      expenses: n(exp.total),
      forfeitedDeposits: n(forfeit.total),
      commissions: n(comm.total),
      purchases: n(purchase.total),
      cogs,
      salaries,
      salaryAdjustments,
      /** Lợi nhuận ước tính theo COGS thực tế (không trừ dồn tiền nhập kho) và lương phân bổ theo ngày lịch + thưởng/phạt. */
      profitEstimate: n(rev.revenue) + n(forfeit.total) - n(exp.total) - n(comm.total) - cogs - salaries - salaryAdjustments,
      appointments: {
        total: count(() => true),
        walkIn: count((r) => r.source === 'WALK_IN'),
        booked: count((r) => r.source !== 'WALK_IN'),
        completed: count((r) => r.status === 'COMPLETED'),
        cancelled: count((r) => r.status === 'CANCELLED'),
        noShow: count((r) => r.status === 'NO_SHOW'),
        pending: count((r) => r.status === 'BOOKED'),
      },
      byDay: byDay.map((r: any) => ({ date: r.d, revenue: n(r.revenue), invoices: n(r.invoices) })),
      byService: byService.map((r: any) => ({ name: r.name, count: n(r.count), revenue: n(r.revenue) })),
      byProduct: byProduct.map((r: any) => ({ name: r.name, count: n(r.count), revenue: n(r.revenue) })),
      byEmployee: byEmployee.map((r: any) => ({ id: r.id, code: r.code, fullName: r.fullName, position: r.position, leadCount: n(r.leadCount), assistCount: n(r.assistCount), revenue: n(r.revenue), commission: n(r.commission) })),
      /** Số lịch (trừ hủy và vắng mặt) theo giờ hẹn. */
      busyHours: busyHours.map((r: any) => ({ hour: n(r.h), count: n(r.c) })),
      lowStock,
      complaints: complaints.map((r: any) => ({ status: r.status, count: n(r.c) })),
      equipmentIssues: equipment,
    };
  }

  /** Danh sách lịch bị hủy / no-show trong khoảng (FR-22). */
  async cancellations(fromQ?: string, toQ?: string, branchId: number | null = null) {
    const { start, end } = this.range(fromQ, toQ);
    return this.ds.query(
      `SELECT a.id, a.code, a."startAt", a.status, a."statusReason", c."fullName", c.phone, c."noShowCount"
       FROM appointments a JOIN customers c ON c.id = a."customerId"
       WHERE a.status IN ('CANCELLED','NO_SHOW') AND a."startAt" >= $1 AND a."startAt" < $2 AND ($3::int IS NULL OR a."branchId" = $3) ORDER BY a."startAt" DESC`,
      [start, end, branchId],
    );
  }

  /**
   * So sánh các chi nhánh trong kỳ: doanh thu, số hóa đơn, số khách (khách có hồ sơ, không tính khách vãng lai dùng chung) và hoa hồng.
   * Doanh thu, hóa đơn và hoa hồng tính đúng như `summary`, nên cộng các chi nhánh bằng số toàn hệ thống.
   * `customers` toàn hệ thống đếm khách không trùng nên có thể nhỏ hơn tổng các chi nhánh (khách ghé nhiều chi nhánh).
   */
  async branches(fromQ?: string, toQ?: string) {
    const { from, to, start, end } = this.range(fromQ, toQ);
    const rows = await this.ds.query(
      `SELECT b.id, b.code, b.name,
              COALESCE(r.revenue,0) revenue, COALESCE(r.invoices,0) invoices, COALESCE(r.customers,0) customers, COALESCE(c.commission,0) commission
       FROM branches b
       LEFT JOIN (SELECT i."branchId", SUM(i.total) revenue, COUNT(*) invoices,
                         COUNT(DISTINCT i."customerId") FILTER (WHERE NOT cu."isAnonymous") customers
                  FROM invoices i LEFT JOIN customers cu ON cu.id = i."customerId"
                  WHERE i.status='PAID' AND i."paidAt" >= $1 AND i."paidAt" < $2 GROUP BY 1) r ON r."branchId" = b.id
       LEFT JOIN (SELECT i."branchId", SUM(cl.amount) commission
                  FROM commission_lines cl JOIN invoices i ON i.id = cl."invoiceId"
                  WHERE cl."earnedAt" >= $1 AND cl."earnedAt" < $2 GROUP BY 1) c ON c."branchId" = b.id
       ORDER BY b.id`,
      [start, end],
    );
    const [all] = await this.ds.query(
      `SELECT COUNT(DISTINCT i."customerId") FILTER (WHERE NOT cu."isAnonymous") customers
       FROM invoices i LEFT JOIN customers cu ON cu.id = i."customerId" WHERE i.status='PAID' AND i."paidAt" >= $1 AND i."paidAt" < $2`,
      [start, end],
    );
    const list = rows.map((r: any) => ({ id: r.id, code: r.code, name: r.name, revenue: n(r.revenue), invoices: n(r.invoices), customers: n(r.customers), commission: n(r.commission) }));
    const sum = (k: 'revenue' | 'invoices' | 'commission') => list.reduce((t: number, r: any) => t + r[k], 0);
    return { from, to, branches: list, total: { revenue: sum('revenue'), invoices: sum('invoices'), commission: sum('commission'), customers: n(all.customers) } };
  }

  /**
   * Phân tích khách hàng: trong kỳ có bao nhiêu khách (không tính khách vãng lai dùng chung), bao nhiêu khách đã từng thanh toán
   * trước kỳ (khách quay lại), giá trị trung bình mỗi khách, và danh sách khách quá `inactiveDays` ngày chưa quay lại.
   */
  async customers(fromQ?: string, toQ?: string, branchId: number | null = null, inactiveDays = 60) {
    const { from, to, start, end } = this.range(fromQ, toQ);
    const days = Math.min(Math.max(Math.round(inactiveDays) || 60, 1), 3650);
    const [r] = await this.ds.query(
      `WITH period AS (
         SELECT i."customerId" id, SUM(i.total) spend FROM invoices i JOIN customers cu ON cu.id = i."customerId"
         WHERE i.status='PAID' AND NOT cu."isAnonymous" AND i."paidAt" >= $1 AND i."paidAt" < $2 AND ($3::int IS NULL OR i."branchId" = $3)
         GROUP BY 1)
       SELECT COUNT(*) customers, COALESCE(SUM(spend),0) revenue,
              COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM invoices p WHERE p."customerId" = period.id AND p.status='PAID' AND p."paidAt" < $1)) AS "returning"
       FROM period`,
      [start, end, branchId],
    );
    const inactive = await this.ds.query(
      `SELECT c.id, c.code, c."fullName", c.phone, c."lastVisitAt", c."visitCount", c."totalSpend",
              FLOOR(EXTRACT(EPOCH FROM (now() - c."lastVisitAt")) / 86400)::int "daysSince"
       FROM customers c
       WHERE NOT c."isAnonymous" AND c."anonymizedAt" IS NULL AND c."visitCount" > 0 AND c."lastVisitAt" < now() - make_interval(days => $1)
         AND ($2::int IS NULL OR EXISTS (SELECT 1 FROM invoices i WHERE i."customerId" = c.id AND i.status='PAID' AND i."branchId" = $2))
       ORDER BY c."totalSpend" DESC, c.id LIMIT 100`,
      [days, branchId],
    );
    const customers = n(r.customers);
    return {
      from, to, inactiveDays: days,
      customers,
      returning: n(r.returning),
      returningRate: customers ? n(r.returning) / customers : 0,
      revenue: n(r.revenue),
      averagePerCustomer: customers ? Math.round(n(r.revenue) / customers) : 0,
      inactive: inactive.map((c: any) => ({ id: c.id, code: c.code, fullName: c.fullName, phone: c.phone, lastVisitAt: c.lastVisitAt, visitCount: n(c.visitCount), totalSpend: n(c.totalSpend), daysSince: n(c.daysSince) })),
    };
  }

  /** Doanh thu hôm nay — dùng cho lễ tân đối soát cuối ngày. */
  async today(branchId: number | null = null) {
    const d = vnDateString(new Date());
    const s = await this.summary(d, d, branchId);
    return { date: d, revenue: s.revenue, invoices: s.invoices, appointments: s.appointments, nextHour: addMinutes(new Date(), 60) };
  }

  /** Dự báo ngày sắp hết thuốc/vật tư dựa trên tốc độ tiêu hao 30 ngày gần nhất. */
  async stockForecast(branchId: number | null = null, windowDays = 30) {
    const rows: any[] = await this.ds.query(
      `SELECT p.id "productId", p.sku, p.name, p.unit, p.stock, p."minStock",
              COALESCE((SELECT SUM(ABS(t.quantity)) FROM inventory_transactions t
                        WHERE t."productId" = p.id AND t.type IN ('SALE', 'USAGE')
                          AND t."createdAt" >= now() - make_interval(days => $2)), 0) AS "usedLast30Days"
         FROM products p
        WHERE p.active AND ($1::int IS NULL OR p."branchId" = $1)`,
      [branchId, windowDays],
    );
    return forecastStockDepletion(
      rows.map((r) => ({
        productId: Number(r.productId),
        sku: r.sku,
        name: r.name,
        unit: r.unit,
        stock: Number(r.stock),
        minStock: Number(r.minStock),
        usedLast30Days: Number(r.usedLast30Days),
      })),
      windowDays,
    );
  }

  /** Cảnh báo bất thường theo thợ (hủy lịch, no-show, khiếu nại, bảo hành sửa lại) trong 30 ngày. */
  async anomalies(branchId: number | null = null) {
    const rows: any[] = await this.ds.query(
      `SELECT e.id "employeeId", e.code, e."fullName",
              COUNT(DISTINCT a.id) AS "totalAppointments",
              COUNT(DISTINCT a.id) FILTER (WHERE a.status = 'CANCELLED') AS "cancelledCount",
              COUNT(DISTINCT a.id) FILTER (WHERE a.status = 'NO_SHOW') AS "noShowCount",
              (SELECT COUNT(*) FROM complaints c
                JOIN invoices inv ON inv.id = c."invoiceId"
                JOIN service_sessions ss ON ss.id = inv."sessionId"
                JOIN service_session_items ssi ON ssi."sessionId" = ss.id
                JOIN service_assignments sa ON sa."itemId" = ssi.id
                WHERE sa."employeeId" = e.id AND c."createdAt" >= now() - interval '30 days') AS "complaintCount",
              (SELECT COUNT(DISTINCT ss2.id) FROM service_sessions ss2
                JOIN service_session_items ssi2 ON ssi2."sessionId" = ss2.id
                JOIN service_assignments sa2 ON sa2."itemId" = ssi2.id
                WHERE sa2."employeeId" = e.id AND ss2."isWarrantyRework" = true
                  AND ss2."createdAt" >= now() - interval '30 days') AS "warrantyReworkCount"
         FROM employees e
         LEFT JOIN appointment_items ai ON ai."leadStylistId" = e.id
         LEFT JOIN appointments a ON a.id = ai."appointmentId" AND a."startAt" >= now() - interval '30 days'
        WHERE e.status = 'ACTIVE' AND e.position = 'STYLIST'
          AND ($1::int IS NULL OR e."branchId" = $1)
        GROUP BY e.id`,
      [branchId],
    );
    return detectStaffAnomalies(
      rows.map((r) => ({
        employeeId: Number(r.employeeId),
        code: r.code,
        fullName: r.fullName,
        totalAppointments: Number(r.totalAppointments),
        cancelledCount: Number(r.cancelledCount),
        noShowCount: Number(r.noShowCount),
        complaintCount: Number(r.complaintCount),
        warrantyReworkCount: Number(r.warrantyReworkCount),
      })),
    );
  }
}

@ApiTags('reports')
@Controller('reports')
export class ReportsController {
  constructor(private readonly svc: ReportsService) {}

  @Roles(Role.OWNER, Role.BRANCH_MANAGER) @Get('summary')
  summary(@CurrentUser() u: AuthUser, @Query('from') from?: string, @Query('to') to?: string, @Query('branchId') branchId?: string) {
    return this.svc.summary(from, to, branchScope(u, branchId));
  }

  /** So sánh doanh thu, số khách, hoa hồng giữa các chi nhánh (chủ salon). */
  @Roles(Role.OWNER) @Get('branches')
  branches(@Query('from') from?: string, @Query('to') to?: string) {
    return this.svc.branches(from, to);
  }

  @Roles(Role.OWNER, Role.BRANCH_MANAGER) @Get('customers')
  customers(@CurrentUser() u: AuthUser, @Query('from') from?: string, @Query('to') to?: string, @Query('branchId') branchId?: string, @Query('inactiveDays') inactiveDays?: string) {
    let days = 60;
    if (inactiveDays !== undefined && inactiveDays !== '') {
      days = Number(inactiveDays);
      if (!Number.isInteger(days) || days < 1) throw new BadRequestException('inactiveDays phải là số nguyên dương');
    }
    return this.svc.customers(from, to, branchScope(u, branchId), days);
  }

  @Roles(Role.OWNER, Role.BRANCH_MANAGER) @Get('cancellations')
  cancellations(@CurrentUser() u: AuthUser, @Query('from') from?: string, @Query('to') to?: string, @Query('branchId') branchId?: string) {
    return this.svc.cancellations(from, to, branchScope(u, branchId));
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST) @Get('today')
  today(@CurrentUser() u: AuthUser, @Query('branchId') branchId?: string) {
    return this.svc.today(branchScope(u, branchId));
  }

  @Roles(Role.OWNER, Role.BRANCH_MANAGER) @Get('intelligence/stock-forecast')
  stockForecast(@CurrentUser() u: AuthUser, @Query('branchId') branchId?: string) {
    return this.svc.stockForecast(branchScope(u, branchId));
  }

  @Roles(Role.OWNER, Role.BRANCH_MANAGER) @Get('intelligence/anomalies')
  anomalies(@CurrentUser() u: AuthUser, @Query('branchId') branchId?: string) {
    return this.svc.anomalies(branchScope(u, branchId));
  }
}

@Module({ controllers: [ReportsController], providers: [ReportsService], exports: [ReportsService] })
export class ReportsModule {}
