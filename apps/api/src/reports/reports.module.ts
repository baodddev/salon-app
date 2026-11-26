import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ApiTags } from '@nestjs/swagger';
import { DataSource } from 'typeorm';
import { AuthUser, CurrentUser, Roles } from '../common/auth.decorators';
import { branchScope } from '../common/branch-scope';
import { Role } from '../common/enums';
import { addMinutes, vnDateString, vnDayRange } from '../common/time';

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
    return { from: f, to: t, start: vnDayRange(f).from, end: vnDayRange(t).to };
  }

  /** `branchId` null = toàn hệ thống; có giá trị thì mọi số liệu chỉ tính trong chi nhánh đó (SL-08). */
  async summary(fromQ?: string, toQ?: string, branchId: number | null = null) {
    const { from, to, start, end } = this.range(fromQ, toQ);
    const b = branchId;
    const q = (sql: string, params: unknown[] = [start, end, b]) => this.ds.query(sql, params);

    const [rev] = await q(`SELECT COALESCE(SUM(total),0) revenue, COUNT(*) invoices, COALESCE(SUM("discountTotal"),0) discounts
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
                                  COUNT(*) FILTER (WHERE c.role='LEAD_STYLIST') "leadCount",
                                  COUNT(*) FILTER (WHERE c.role='ASSISTANT') "assistCount",
                                  COALESCE(SUM(c."baseAmount") FILTER (WHERE c.role='LEAD_STYLIST'),0) revenue,
                                  COALESCE(SUM(c.amount),0) commission
                                FROM commission_lines c JOIN employees e ON e.id = c."employeeId"
                                WHERE c."earnedAt" >= $1 AND c."earnedAt" < $2 AND ($3::int IS NULL OR e."branchId" = $3)
                                GROUP BY e.id ORDER BY revenue DESC`);
    const appts = await q(`SELECT status, source, COUNT(*) c FROM appointments WHERE "startAt" >= $1 AND "startAt" < $2 AND ($3::int IS NULL OR "branchId" = $3) GROUP BY status, source`);
    const busyHours = await q(`SELECT EXTRACT(HOUR FROM "startAt" AT TIME ZONE 'Asia/Ho_Chi_Minh')::int h, COUNT(*) c
                               FROM appointments WHERE status NOT IN ('CANCELLED','NO_SHOW') AND "startAt" >= $1 AND "startAt" < $2 AND ($3::int IS NULL OR "branchId" = $3)
                               GROUP BY 1 ORDER BY 1`);
    const [exp] = await q(`SELECT COALESCE(SUM(amount),0) total FROM expenses WHERE date >= $1 AND date <= $2 AND ($3::int IS NULL OR "branchId" = $3)`, [from, to, b]);
    // Tiền cọc bị giữ lại (khách bùng/hủy muộn) là thu nhập; hoa hồng và tiền nhập hàng là chi phí chưa nằm trong `expenses`.
    const [forfeit] = await q(`SELECT COALESCE(SUM("depositAmount"),0) total FROM appointments WHERE "depositStatus" = 'FORFEITED' AND "updatedAt" >= $1 AND "updatedAt" < $2 AND ($3::int IS NULL OR "branchId" = $3)`);
    const [comm] = await q(`SELECT COALESCE(SUM(amount),0) total FROM commission_lines c JOIN employees e ON e.id = c."employeeId" WHERE c."earnedAt" >= $1 AND c."earnedAt" < $2 AND ($3::int IS NULL OR e."branchId" = $3)`);
    const [purchase] = await q(`SELECT COALESCE(SUM(t.quantity * t."unitCost"),0) total FROM inventory_transactions t JOIN products p ON p.id = t."productId" WHERE t.type = 'RECEIPT' AND t."createdAt" >= $1 AND t."createdAt" < $2 AND ($3::int IS NULL OR p."branchId" = $3)`);
    // ponytail: lương cơ bản tính theo ngày (lương tháng ÷ 30 × số ngày trong kỳ), chưa tính thưởng/phạt; khớp bảng lương khi xem đúng một tháng.
    const days = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
    const [sal] = await this.ds.query(`SELECT COALESCE(SUM("baseSalary"),0) total FROM employees WHERE status <> 'INACTIVE' AND position <> 'OWNER' AND ($1::int IS NULL OR "branchId" = $1)`, [b]);
    const salaries = Math.round((n(sal.total) / 30) * days);
    const lowStock = await this.ds.query(`SELECT id, sku, name, stock, "minStock", unit FROM products WHERE active AND stock <= "minStock" AND ($1::int IS NULL OR "branchId" = $1) ORDER BY stock`, [b]);
    // shortcut: khiếu nại chưa gắn chi nhánh nên luôn tính toàn hệ thống; lọc khi Complaint có cột branchId.
    const complaints = await this.ds.query(`SELECT status, COUNT(*) c FROM complaints GROUP BY status`);
    const equipment = await this.ds.query(`SELECT id, code, name, status FROM equipment WHERE status IN ('MAINTENANCE','BROKEN') AND ($1::int IS NULL OR "branchId" = $1)`, [b]);

    const count = (pred: (r: any) => boolean) => appts.filter(pred).reduce((s: number, r: any) => s + n(r.c), 0);
    return {
      from, to,
      revenue: n(rev.revenue),
      invoices: n(rev.invoices),
      discounts: n(rev.discounts),
      expenses: n(exp.total),
      forfeitedDeposits: n(forfeit.total),
      commissions: n(comm.total),
      purchases: n(purchase.total),
      salaries,
      /** Doanh thu hóa đơn + cọc bị giữ − chi phí − hoa hồng − tiền nhập hàng − lương cơ bản. */
      profitEstimate: n(rev.revenue) + n(forfeit.total) - n(exp.total) - n(comm.total) - n(purchase.total) - salaries,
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

  /** Doanh thu hôm nay — dùng cho lễ tân đối soát cuối ngày. */
  async today(branchId: number | null = null) {
    const d = vnDateString(new Date());
    const s = await this.summary(d, d, branchId);
    return { date: d, revenue: s.revenue, invoices: s.invoices, appointments: s.appointments, nextHour: addMinutes(new Date(), 60) };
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

  @Roles(Role.OWNER, Role.BRANCH_MANAGER) @Get('cancellations')
  cancellations(@CurrentUser() u: AuthUser, @Query('from') from?: string, @Query('to') to?: string, @Query('branchId') branchId?: string) {
    return this.svc.cancellations(from, to, branchScope(u, branchId));
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST) @Get('today')
  today(@CurrentUser() u: AuthUser, @Query('branchId') branchId?: string) {
    return this.svc.today(branchScope(u, branchId));
  }
}

@Module({ controllers: [ReportsController], providers: [ReportsService] })
export class ReportsModule {}
