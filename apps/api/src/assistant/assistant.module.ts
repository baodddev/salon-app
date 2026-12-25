import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  Post,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsNotEmpty, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { DataSource } from 'typeorm';
import { AppointmentsModule } from '../appointments/appointments.module';
import { AppointmentsService } from '../appointments/appointments.service';
import { AuthUser, CurrentUser, Roles } from '../common/auth.decorators';
import { branchScope } from '../common/branch-scope';
import { DESK_ROLES, LeaveRequestStatus, Role, ServiceStatus, STAFF_ROLES } from '../common/enums';
import { vnDateString, vnTimeString } from '../common/time';
import { CustomersModule, CustomersService } from '../customers/customers.module';
import { EmployeesModule, EmployeesService } from '../employees/employees.module';
import { InventoryModule, InventoryService } from '../inventory/inventory.module';
import { ReportsModule, ReportsService } from '../reports/reports.module';
import { SessionsModule, SessionsService } from '../sessions/sessions.module';
import { normalizeVi, parseCommand, ServiceOption } from './assistant.engine';
import { classifyWithLlm, isLlmConfigured } from './assistant.llm';

export class AssistantQueryDto {
  @IsString()
  @IsNotEmpty({ message: 'Vui lòng nhập yêu cầu' })
  @MaxLength(500)
  message: string;

  @IsOptional()
  @IsInt()
  branchId?: number | null;
}

export class AssistantConfirmDto {
  @IsIn(['CREATE_APPOINTMENT', 'CHECK_IN', 'APPROVE_LEAVE', 'REJECT_LEAVE'])
  actionType: 'CREATE_APPOINTMENT' | 'CHECK_IN' | 'APPROVE_LEAVE' | 'REJECT_LEAVE';

  @IsObject()
  payload: Record<string, any>;
}

export interface AssistantRowAction {
  label: string;
  tone?: 'primary' | 'ghost';
  confirm?: { actionType: AssistantConfirmDto['actionType']; payload: Record<string, any> };
  to?: string;
  prompt?: string;
}

export interface AssistantCardRow {
  label: string;
  value: string;
  tone?: 'ok' | 'warn' | 'bad' | 'info' | 'muted';
  actions?: AssistantRowAction[];
}

export interface AssistantCard {
  title: string;
  subtitle?: string;
  rows: AssistantCardRow[];
}

export interface AssistantConfirmation {
  actionType: AssistantConfirmDto['actionType'];
  title: string;
  fields: { label: string; value: string }[];
  warning?: string;
  confirmLabel: string;
  payload: Record<string, any>;
}

export interface AssistantResponse {
  reply: string;
  mode: 'fast' | 'llm';
  elapsedMs: number;
  cards?: AssistantCard[];
  confirmation?: AssistantConfirmation;
  links?: { label: string; to: string }[];
  suggestions?: string[];
}

const fmtVnd = (v: number) => `${Math.round(v || 0).toLocaleString('vi-VN')} ₫`;

function quickActionsFor(role: Role): { label: string; command: string }[] {
  if (role === Role.OWNER) {
    return [
      { label: 'Doanh thu hôm nay', command: '/doanh-thu' },
      { label: 'Hàng sắp hết', command: '/sap-het' },
      { label: 'Duyệt nghỉ phép', command: '/don-nghi' },
      { label: 'Ghế trống', command: '/ghe-trong' },
    ];
  }
  if (DESK_ROLES.includes(role)) {
    return [
      { label: 'Lịch hôm nay', command: '/lich-hom-nay' },
      { label: 'Ghế trống', command: '/ghe-trong' },
      { label: 'Đang phục vụ', command: '/dang-phuc-vu' },
      { label: 'Hàng chờ walk-in', command: '/walk-in' },
    ];
  }
  return [
    { label: 'Lịch hôm nay của tôi', command: '/ngay-cua-toi' },
    { label: 'Hoa hồng tháng này', command: '/hoa-hong' },
    { label: 'Ca làm của tôi', command: 'ca của tôi' },
  ];
}

function navShortcutsFor(role: Role): { label: string; to: string }[] {
  if (role === Role.OWNER) {
    return [
      { label: 'Tổng quan', to: '/tong-quan' },
      { label: 'Lịch hôm nay', to: '/lich-hom-nay' },
      { label: 'Hóa đơn', to: '/hoa-don' },
      { label: 'Kho', to: '/kho' },
      { label: 'Ca làm việc', to: '/ca-lam' },
      { label: 'Bảng lương', to: '/luong' },
    ];
  }
  if (DESK_ROLES.includes(role)) {
    return [
      { label: 'Lịch hôm nay', to: '/lich-hom-nay' },
      { label: 'Đang phục vụ', to: '/phuc-vu' },
      { label: 'Hàng chờ walk-in', to: '/hang-cho-walk-in' },
      { label: 'Hóa đơn', to: '/hoa-don' },
      { label: 'Khách hàng', to: '/khach-hang' },
      { label: 'Kho', to: '/kho' },
    ];
  }
  return [
    { label: 'Ngày của tôi', to: '/ngay-cua-toi' },
    { label: 'Ca làm việc', to: '/ca-cua-toi' },
    { label: 'Hoa hồng của tôi', to: '/hoa-hong-cua-toi' },
    { label: 'Lương của tôi', to: '/luong-cua-toi' },
  ];
}

const APPT_STATUS_VI: Record<string, string> = {
  BOOKED: 'Đã đặt',
  CONFIRMED: 'Đã xác nhận',
  LATE: 'Đến trễ',
  CHECKED_IN: 'Đã check-in',
  IN_SERVICE: 'Đang phục vụ',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
  NO_SHOW: 'Vắng mặt',
};

@Injectable()
export class AssistantService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly appointments: AppointmentsService,
    private readonly reports: ReportsService,
    private readonly inventory: InventoryService,
    private readonly employees: EmployeesService,
    private readonly sessions: SessionsService,
    private readonly customers: CustomersService,
  ) {}

  meta(user: AuthUser) {
    return {
      role: user.role,
      branchId: user.branchId,
      llmEnabled: isLlmConfigured(),
      quickActions: quickActionsFor(user.role),
      navShortcuts: navShortcutsFor(user.role),
    };
  }

  private async loadServices(): Promise<(ServiceOption & { basePrice: number; durationMinutes: number })[]> {
    return this.ds.query(
      `SELECT id, code, name, category, "basePrice", "durationMinutes" FROM services WHERE status = $1 ORDER BY id`,
      [ServiceStatus.ACTIVE],
    );
  }

  private async findEmployeeByCode(code: string | null, branchId: number | null) {
    if (!code) return null;
    const rows: { id: number; code: string; fullName: string; branchId: number | null }[] = await this.ds.query(
      `SELECT id, code, "fullName", "branchId" FROM employees WHERE UPPER(code) = UPPER($1) AND status = 'ACTIVE' AND ($2::int IS NULL OR "branchId" = $2) LIMIT 1`,
      [code, branchId],
    );
    return rows[0] ?? null;
  }

  async query(dto: AssistantQueryDto, user: AuthUser): Promise<AssistantResponse> {
    const started = Date.now();
    const today = vnDateString(new Date());
    const services = await this.loadServices();
    let parsed = parseCommand(dto.message, today, services);
    let mode: 'fast' | 'llm' = 'fast';

    if (parsed.intent === 'HELP' && isLlmConfigured()) {
      const llmParsed = await classifyWithLlm(dto.message, today, services);
      if (llmParsed && llmParsed.intent !== 'HELP') {
        parsed = llmParsed;
        mode = 'llm';
      }
    }

    const done = (res: Omit<AssistantResponse, 'mode' | 'elapsedMs'>): AssistantResponse => ({
      ...res,
      mode,
      elapsedMs: Date.now() - started,
    });

    const isDesk = DESK_ROLES.includes(user.role);
    const isOwner = user.role === Role.OWNER;
    const scopedBranchId = isDesk ? branchScope(user, dto.branchId) : user.branchId;
    const { intent, entities } = parsed;

    // --- DOANH THU (HÔM NAY / KHOẢNG NGÀY) ---
    if (intent === 'REVENUE_TODAY') {
      if (!isDesk) {
        return done({ reply: 'Chức năng doanh thu chỉ dành cho chủ salon và lễ tân.', suggestions: quickActionsFor(user.role).map((q) => q.command) });
      }
      const range = entities.dateRange ?? { from: today, to: today, label: 'hôm nay' };
      const isTodayOnly = range.from === today && range.to === today;
      const periodText = range.from === range.to ? `${range.label} (${range.from})` : `${range.label} (${range.from} → ${range.to})`;
      const normMsg = normalizeVi(dto.message);
      const wantsBranchCompare = /\b(vs|so sanh|cn\s*\d|chi nhanh|toan he thong|tat ca)\b/.test(normMsg);
      if (isOwner && (!dto.branchId || wantsBranchCompare)) {
        const compare = await this.reports.branches(range.from, range.to);
        const rows: AssistantCardRow[] = compare.branches.map((b: any) => ({
          label: b.name,
          value: `${fmtVnd(b.revenue)} · ${b.invoices} HĐ`,
          tone: b.revenue > 0 ? 'ok' : 'muted',
        }));
        rows.push({ label: 'Tổng cộng', value: `${fmtVnd(compare.total.revenue)} · ${compare.total.invoices} HĐ`, tone: 'info' });
        return done({
          reply: `Doanh thu ${periodText} toàn hệ thống là ${fmtVnd(compare.total.revenue)}.`,
          cards: [{ title: `So sánh doanh thu · ${range.from === range.to ? range.from : `${range.from} → ${range.to}`}`, rows }],
          links: [{ label: 'Mở Tổng quan', to: '/tong-quan' }, { label: 'Mở Hóa đơn', to: '/hoa-don' }],
          suggestions: ['/sap-het', '/don-nghi'],
        });
      }
      if (isTodayOnly) {
        const r = await this.reports.today(scopedBranchId);
        return done({
          reply: `Doanh thu hôm nay (${r.date}): ${fmtVnd(r.revenue)} từ ${r.invoices} hóa đơn đã thanh toán.`,
          cards: [{
            title: `Tổng kết hôm nay · ${r.date}`,
            rows: [
              { label: 'Doanh thu', value: fmtVnd(r.revenue), tone: r.revenue > 0 ? 'ok' : 'muted' },
              { label: 'Hóa đơn đã thu', value: `${r.invoices}` },
              { label: 'Lịch hoàn tất', value: `${r.appointments.completed}/${r.appointments.total}` },
              { label: 'Lịch chờ xác nhận', value: `${r.appointments.pending}`, tone: r.appointments.pending > 0 ? 'warn' : 'muted' },
            ],
          }],
          links: [{ label: 'Mở Hóa đơn', to: '/hoa-don' }, ...(isOwner ? [{ label: 'Mở Tổng quan', to: '/tong-quan' }] : [])],
          suggestions: ['/sap-het', '/lich-hom-nay'],
        });
      }
      const r = await this.reports.summary(range.from, range.to, scopedBranchId);
      const rows: AssistantCardRow[] = [
        { label: 'Doanh thu', value: fmtVnd(r.revenue), tone: r.revenue > 0 ? 'ok' : 'muted' },
        { label: 'Hóa đơn đã thu', value: `${r.invoices}` },
        { label: 'Lịch hoàn tất', value: `${r.appointments.completed}/${r.appointments.total}` },
      ];
      if (r.discounts > 0) rows.push({ label: 'Đã giảm giá', value: fmtVnd(r.discounts), tone: 'muted' });
      if (isOwner) rows.push({ label: 'Lợi nhuận ước tính', value: fmtVnd(r.profitEstimate), tone: r.profitEstimate >= 0 ? 'info' : 'bad' });
      return done({
        reply: `Doanh thu ${periodText}: ${fmtVnd(r.revenue)} từ ${r.invoices} hóa đơn đã thanh toán.`,
        cards: [{
          title: `Tổng kết ${range.label} · ${range.from === range.to ? range.from : `${range.from} → ${range.to}`}`,
          rows,
        }],
        links: [{ label: 'Mở Hóa đơn', to: '/hoa-don' }, ...(isOwner ? [{ label: 'Mở Tổng quan', to: '/tong-quan' }] : [])],
        suggestions: ['/doanh-thu', 'doanh thu tháng này'],
      });
    }

    // --- HÀNG SẮP HẾT ---
    if (intent === 'LOW_STOCK') {
      if (!isDesk) {
        return done({ reply: 'Chỉ chủ salon và lễ tân mới xem cảnh báo tồn kho.' });
      }
      const items = await this.inventory.lowStock(scopedBranchId);
      if (!items.length) {
        return done({
          reply: 'Tất cả mặt hàng trong kho đều đang trên ngưỡng cảnh báo.',
          links: [{ label: 'Mở Kho', to: '/kho' }],
        });
      }
      const top = items.slice(0, 8);
      const scopeNote = scopedBranchId ? ' (chi nhánh đang chọn)' : ' (toàn hệ thống)';
      return done({
        reply: `Có ${items.length} mặt hàng sắp hết hoặc dưới ngưỡng tồn tối thiểu${scopeNote}.`,
        cards: [{
          title: `Cảnh báo tồn kho (${items.length})${scopeNote}`,
          rows: top.map((p: any) => ({
            label: `${p.name}${p.sku ? ` · ${p.sku}` : ''}`,
            value: `Còn ${p.stock} ${p.unit} (tối thiểu ${p.minStock})`,
            tone: Number(p.stock) <= 0 ? 'bad' : 'warn',
          })),
        }],
        links: [{ label: 'Mở Kho để nhập hàng', to: '/kho' }],
        suggestions: ['/doanh-thu', '/don-nghi'],
      });
    }

    // --- GHẾ TRỐNG ---
    if (intent === 'FREE_CHAIRS') {
      if (!isDesk) return done({ reply: 'Chỉ chủ salon và lễ tân mới kiểm tra ghế trống.' });
      const chairs = await this.sessions.chairs(user, scopedBranchId ? String(scopedBranchId) : undefined);
      return done({
        reply: chairs.length ? `Hiện còn ${chairs.length} ghế trống sẵn sàng phục vụ.` : 'Hiện không còn ghế trống nào khả dụng.',
        cards: [{
          title: `Ghế trống hiện tại (${chairs.length})`,
          rows: chairs.length
            ? chairs.map((c: string) => ({ label: c, value: 'Sẵn sàng', tone: 'ok' as const }))
            : [{ label: 'Tất cả ghế đang sử dụng hoặc bảo trì', value: '—', tone: 'warn' as const }],
        }],
        links: [{ label: 'Mở Đang phục vụ', to: '/phuc-vu' }, { label: 'Mở Hàng chờ walk-in', to: '/hang-cho-walk-in' }],
      });
    }

    // --- ĐƠN NGHỈ PHÉP CHỜ DUYỆT ---
    if (intent === 'PENDING_LEAVES') {
      if (!isOwner) return done({ reply: 'Chỉ chủ salon mới xem và duyệt đơn xin nghỉ phép.' });
      const list = await this.employees.listLeaveRequests(LeaveRequestStatus.PENDING);
      if (!list.length) {
        return done({ reply: 'Không có đơn xin nghỉ phép nào đang chờ duyệt.', links: [{ label: 'Mở Ca làm việc', to: '/ca-lam' }] });
      }
      const first = list[0];
      const hasSingleConfirm = list.length === 1;
      const shown = list.slice(0, 6);
      return done({
        reply: hasSingleConfirm
          ? `Có 1 đơn xin nghỉ đang chờ duyệt của ${first.employee.fullName}.`
          : `Có ${list.length} đơn xin nghỉ đang chờ duyệt. Bạn có thể duyệt hoặc từ chối từng đơn bên dưới.`,
        cards: [{
          title: `Đơn nghỉ chờ duyệt (${list.length})`,
          subtitle: list.length > shown.length ? `Hiển thị ${shown.length}/${list.length} đơn đầu tiên` : undefined,
          rows: shown.map((r) => ({
            label: `${r.employee.fullName} · ${r.date} (${r.fromTime}–${r.toTime})`,
            value: r.reason || 'Chờ duyệt',
            tone: 'warn' as const,
            actions: hasSingleConfirm
              ? undefined
              : [
                  {
                    label: 'Duyệt',
                    confirm: { actionType: 'APPROVE_LEAVE', payload: { id: r.id } },
                  },
                  {
                    label: 'Từ chối',
                    tone: 'ghost',
                    confirm: { actionType: 'REJECT_LEAVE', payload: { id: r.id } },
                  },
                ],
          })),
        }],
        confirmation: hasSingleConfirm ? {
          actionType: 'APPROVE_LEAVE',
          title: `Duyệt đơn nghỉ · ${first.employee.fullName}`,
          fields: [
            { label: 'Ngày', value: first.date },
            { label: 'Khung giờ', value: `${first.fromTime}–${first.toTime}` },
            { label: 'Lý do', value: first.reason || 'Không ghi chú' },
          ],
          warning: 'Khi duyệt, hệ thống tự động xếp lại lịch hẹn bị ảnh hưởng (nếu có).',
          confirmLabel: 'Duyệt & xếp lại lịch',
          payload: { id: first.id },
        } : undefined,
        links: [{ label: 'Mở Ca làm việc', to: '/ca-lam' }],
      });
    }

    // --- LỊCH HÔM NAY ---
    if (intent === 'TODAY_APPOINTMENTS') {
      if (!isDesk) {
        return this.handleMyDay(user, entities.date ?? today, done);
      }
      const targetDate = entities.date ?? today;
      const list = await this.appointments.listByDate(targetDate, scopedBranchId);
      const pending = list.filter((a) => ['BOOKED', 'CONFIRMED', 'LATE'].includes(a.status));
      const shown = list.slice(0, 8);
      return done({
        reply: `Ngày ${targetDate} có ${list.length} lịch hẹn (${pending.length} chưa check-in).`,
        cards: [{
          title: `Lịch hẹn · ${targetDate}`,
          subtitle: list.length > shown.length ? `Hiển thị ${shown.length}/${list.length} lịch đầu tiên` : undefined,
          rows: shown.map((a) => ({
            label: `${vnTimeString(a.startAt)} · ${a.customer.fullName}`,
            value: APPT_STATUS_VI[a.status] ?? a.status,
            tone: a.status === 'LATE' ? 'bad' : a.status === 'IN_SERVICE' ? 'ok' : a.status === 'BOOKED' ? 'warn' : 'info',
            actions: ['BOOKED', 'CONFIRMED', 'LATE'].includes(a.status) && a.depositStatus !== 'REQUIRED'
              ? [{ label: 'Check-in', confirm: { actionType: 'CHECK_IN', payload: { appointmentId: a.id } } }]
              : undefined,
          })),
        }],
        links: [{ label: 'Mở Lịch hôm nay', to: '/lich-hom-nay' }],
        suggestions: ['/ghe-trong', '/dang-phuc-vu'],
      });
    }

    // --- ĐANG PHỤC VỤ ---
    if (intent === 'ACTIVE_SESSIONS') {
      if (!isDesk) {
        const mine = user.employeeId ? await this.sessions.listForEmployee(user.employeeId) : [];
        return done({
          reply: `Bạn đang tham gia ${mine.length} phiên phục vụ.`,
          cards: mine.length ? [{
            title: 'Phiên của tôi',
            rows: mine.map((s) => ({ label: `${s.code} · ${s.customer?.fullName ?? s.walkInName ?? 'Khách'}`, value: s.chair ?? 'Chưa gán ghế', tone: 'ok' })),
          }] : undefined,
          links: [{ label: 'Mở Ngày của tôi', to: '/ngay-cua-toi' }],
        });
      }
      const list = await this.sessions.listActive(scopedBranchId);
      return done({
        reply: `Hiện có ${list.length} phiên phục vụ đang mở.`,
        cards: [{
          title: `Đang phục vụ (${list.length})`,
          rows: list.slice(0, 8).map((s) => ({
            label: `${s.chair ?? 'Chưa ghế'} · ${s.customer?.fullName ?? s.walkInName ?? 'Khách vãng lai'}`,
            value: s.status === 'AWAITING_PAYMENT' ? 'Chờ thanh toán' : s.status === 'IN_SERVICE' ? 'Đang làm' : 'Mới mở',
            tone: s.status === 'AWAITING_PAYMENT' ? 'warn' : 'ok',
          })),
        }],
        links: [{ label: 'Mở Đang phục vụ', to: '/phuc-vu' }, { label: 'Mở Hóa đơn', to: '/hoa-don' }],
      });
    }

    // --- HÀNG CHỜ WALK-IN ---
    if (intent === 'WALKIN_QUEUE') {
      if (!isDesk) return done({ reply: 'Chỉ chủ salon và lễ tân mới xem hàng chờ walk-in.' });
      const list = await this.appointments.queueList(scopedBranchId);
      return done({
        reply: list.length ? `Hàng chờ walk-in hiện có ${list.length} khách.` : 'Hàng chờ walk-in đang trống.',
        cards: list.length ? [{
          title: `Hàng chờ walk-in (${list.length})`,
          rows: list.slice(0, 8).map((q: any) => ({
            label: `${q.name}${q.phone ? ` · ${q.phone}` : ''}`,
            value: q.note || 'Đang chờ',
            tone: 'warn',
          })),
        }] : undefined,
        links: [{ label: 'Mở Hàng chờ walk-in', to: '/hang-cho-walk-in' }, { label: 'Ghế trống', to: '/phuc-vu' }],
      });
    }

    // --- LỊCH CỦA TÔI (Stylist / Thợ phụ) ---
    if (intent === 'MY_DAY') {
      return this.handleMyDay(user, entities.date ?? today, done);
    }

    // --- HOA HỒNG CỦA TÔI ---
    if (intent === 'MY_COMMISSION') {
      if (!user.employeeId) {
        return done({ reply: 'Tài khoản này không gắn hồ sơ nhân viên để xem hoa hồng.', links: isOwner ? [{ label: 'Mở Hoa hồng', to: '/hoa-hong' }] : undefined });
      }
      const month = entities.month ?? today.slice(0, 7);
      const start = `${month}-01T00:00:00+07:00`;
      const [y, m] = month.split('-').map(Number);
      const nextMonth = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
      const end = `${nextMonth}T00:00:00+07:00`;
      const [agg] = await this.ds.query(
        `SELECT COALESCE(SUM(amount),0) total, COUNT(*) cnt FROM commission_lines WHERE "employeeId" = $1 AND "earnedAt" >= $2 AND "earnedAt" < $3`,
        [user.employeeId, start, end],
      );
      return done({
        reply: `Hoa hồng tháng ${month} của bạn: ${fmtVnd(Number(agg?.total ?? 0))} (${agg?.cnt ?? 0} dòng).`,
        cards: [{
          title: `Hoa hồng · ${month}`,
          rows: [
            { label: 'Tổng cộng', value: fmtVnd(Number(agg?.total ?? 0)), tone: 'ok' },
            { label: 'Số dịch vụ tính hoa hồng', value: `${agg?.cnt ?? 0}` },
          ],
        }],
        links: [{ label: 'Mở Hoa hồng của tôi', to: '/hoa-hong-cua-toi' }],
      });
    }

    // --- TÌM KHÁCH ---
    if (intent === 'FIND_CUSTOMER') {
      if (!isDesk) return done({ reply: 'Chỉ chủ salon và lễ tân mới tra cứu hồ sơ khách hàng.' });
      const q = entities.query ?? entities.phone ?? entities.customerName ?? '';
      if (!q) return done({ reply: 'Bạn nhập tên hoặc số điện thoại khách nhé. Ví dụ: `tìm khách 0901234567`.' });
      const list = await this.customers.search(user, q);
      if (!list.length) {
        return done({ reply: `Không tìm thấy khách nào khớp "${q}".`, links: [{ label: 'Mở Khách hàng', to: '/khach-hang' }] });
      }
      return done({
        reply: `Tìm thấy ${list.length} khách khớp "${q}".`,
        cards: [{
          title: `Kết quả tìm kiếm (${list.length})`,
          rows: list.slice(0, 6).map((c) => ({
            label: `${c.fullName} · ${c.phone}`,
            value: `${c.visitCount} lần · ${c.noShowCount ? `${c.noShowCount} bùng` : 'Uy tín'}`,
            tone: c.noShowCount >= 2 ? 'warn' : 'ok',
          })),
        }],
        links: [{ label: 'Mở Khách hàng', to: '/khach-hang' }],
      });
    }

    // --- CHECK-IN NHANH (HITL) ---
    if (intent === 'CHECK_IN') {
      if (!isDesk) return done({ reply: 'Chỉ chủ salon và lễ tân mới check-in khách tại quầy.' });
      const list = await this.appointments.listByDate(today, scopedBranchId);
      const needle = (entities.phone || entities.customerName || '').toLowerCase();
      const candidates = list.filter((a) => {
        if (!['BOOKED', 'CONFIRMED', 'LATE'].includes(a.status)) return false;
        if (!needle) return true;
        return a.customer.phone.includes(needle) || a.customer.fullName.toLowerCase().includes(needle) || a.code.toLowerCase().includes(needle);
      });
      if (!candidates.length) {
        return done({
          reply: needle ? `Không thấy lịch chờ check-in nào hôm nay khớp "${needle}".` : 'Không còn lịch chờ check-in hôm nay.',
          links: [{ label: 'Mở Lịch hôm nay', to: '/lich-hom-nay' }],
        });
      }
      if (candidates.length > 1) {
        const shown = candidates.slice(0, 8);
        return done({
          reply: needle
            ? `Tìm thấy ${candidates.length} lịch chờ check-in khớp "${needle}". Chọn khách cần check-in bên dưới.`
            : `Có ${candidates.length} lịch đang chờ check-in hôm nay. Chọn khách cần check-in bên dưới.`,
          cards: [{
            title: `Lịch chờ check-in (${candidates.length})`,
            subtitle: candidates.length > shown.length ? `Hiển thị ${shown.length}/${candidates.length} lịch đầu tiên` : undefined,
            rows: shown.map((a) => {
              const depositBlocked = a.depositStatus === 'REQUIRED';
              return {
                label: `${vnTimeString(a.startAt)} · ${a.customer.fullName} (${a.customer.phone})`,
                value: depositBlocked ? 'Chờ đặt cọc' : APPT_STATUS_VI[a.status] ?? a.status,
                tone: depositBlocked ? 'warn' as const : a.status === 'LATE' ? 'bad' as const : 'info' as const,
                actions: depositBlocked
                  ? undefined
                  : [{ label: 'Check-in', confirm: { actionType: 'CHECK_IN', payload: { appointmentId: a.id } } }],
              };
            }),
          }],
          links: [{ label: 'Mở Lịch hôm nay', to: '/lich-hom-nay' }],
        });
      }
      const target = candidates[0];
      const depositBlocked = target.depositStatus === 'REQUIRED';
      return done({
        reply: depositBlocked
          ? `Tìm thấy lịch ${target.code} của ${target.customer.fullName} nhưng đang chờ đặt cọc.`
          : `Sẵn sàng check-in cho ${target.customer.fullName} (${vnTimeString(target.startAt)}). Bấm xác nhận để tạo phiên phục vụ.`,
        confirmation: depositBlocked ? undefined : {
          actionType: 'CHECK_IN',
          title: `Xác nhận check-in · ${target.code}`,
          fields: [
            { label: 'Khách hàng', value: `${target.customer.fullName} · ${target.customer.phone}` },
            { label: 'Giờ hẹn', value: `${vnTimeString(target.startAt)} · ${APPT_STATUS_VI[target.status] ?? target.status}` },
            { label: 'Dịch vụ', value: target.items.map((i) => i.service.name).join(', ') },
          ],
          confirmLabel: 'Xác nhận check-in',
          payload: { appointmentId: target.id },
        },
        links: [{ label: 'Mở Lịch hôm nay', to: '/lich-hom-nay' }],
      });
    }

    // --- ĐẶT LỊCH NHANH (HITL) ---
    if (intent === 'BOOK_APPOINTMENT') {
      if (!isDesk) return done({ reply: 'Chỉ chủ salon và lễ tân mới đặt lịch hộ khách tại quầy.' });
      const date = entities.date ?? today;
      const missing: string[] = [];
      if (!entities.phone) missing.push('SĐT');
      if (!entities.time) missing.push('giờ hẹn');
      if (!entities.serviceIds.length) missing.push('dịch vụ');
      if (missing.length) {
        return done({
          reply: `Thiếu ${missing.join(', ')} để kiểm tra giờ trống. Ví dụ gõ nhanh:\n"Đặt chị Lan 0901234567 cắt 15:00 hôm nay ST-001"`,
          suggestions: ['Đặt chị Lan 0901234567 cắt 15:00 hôm nay ST-001'],
        });
      }
      const stylist = await this.findEmployeeByCode(entities.stylistCode, scopedBranchId);
      const selectedServices = services.filter((s) => entities.serviceIds.includes(s.id));
      const avail = await this.appointments.availability({
        date,
        serviceIds: entities.serviceIds,
        stylistId: stylist?.id ?? null,
        branchId: scopedBranchId,
      });
      const slot = avail.slots.find((s) => s.time === entities.time);
      const nextFree = avail.slots.filter((s) => s.available).slice(0, 3).map((s) => s.time);
      const customerName = entities.customerName || 'Khách đặt nhanh';

      if (!slot || !slot.available) {
        return done({
          reply: `Khung ${entities.time} ngày ${date} không trống${slot?.reason ? `: ${slot.reason}` : '.'}${nextFree.length ? ` Giờ trống gợi ý: ${nextFree.join(', ')}.` : ''}`,
          suggestions: nextFree.map((t) => `Đặt ${customerName} ${entities.phone} ${selectedServices.map((s) => s.name).join(' ')} ${t} ${date}${stylist ? ` ${stylist.code}` : ''}`),
        });
      }

      return done({
        reply: `Đã kiểm tra: khung ${entities.time} ngày ${date} còn trống. Bấm xác nhận để tạo lịch ngay.`,
        confirmation: {
          actionType: 'CREATE_APPOINTMENT',
          title: 'Xác nhận đặt lịch mới',
          fields: [
            { label: 'Khách hàng', value: `${customerName} · ${entities.phone}` },
            { label: 'Dịch vụ', value: selectedServices.map((s) => s.name).join(' + ') },
            { label: 'Chi nhánh', value: avail.branch.name },
            { label: 'Stylist', value: stylist ? `${stylist.code} · ${stylist.fullName}` : 'Tự xếp thợ phù hợp' },
            { label: 'Thời gian', value: `${date} · ${entities.time} (${avail.totalDuration} phút)` },
            { label: 'Tạm tính', value: `${fmtVnd(avail.totalPrice)}${avail.depositRequired ? ' · Cần đặt cọc' : ''}` },
          ],
          confirmLabel: 'Xác nhận đặt lịch',
          payload: {
            date,
            time: entities.time,
            serviceIds: entities.serviceIds,
            stylistId: stylist?.id ?? null,
            branchId: avail.branch.id,
            customer: { fullName: customerName, phone: entities.phone },
          },
        },
      });
    }

    // --- FALLBACK / HELP ---
    return done({
      reply: 'Chọn nhanh thao tác bên dưới hoặc gõ lệnh ngắn (ví dụ: `/doanh-thu`, `/sap-het`, `/ghe-trong`, hoặc "Đặt chị Lan 0901234567 cắt 15:00 hôm nay").',
      suggestions: quickActionsFor(user.role).map((q) => q.command),
      links: navShortcutsFor(user.role).slice(0, 3),
    });
  }

  private async handleMyDay(user: AuthUser, date: string, done: (r: Omit<AssistantResponse, 'mode' | 'elapsedMs'>) => AssistantResponse) {
    if (!user.employeeId) {
      return done({ reply: 'Tài khoản này chưa gắn hồ sơ thợ để xem lịch cá nhân.' });
    }
    const all = await this.appointments.listForEmployee(user.employeeId, date);
    const list = all.filter((a) => a.status !== 'CANCELLED');
    const cancelledCount = all.length - list.length;
    return done({
      reply: `Ngày ${date} bạn có ${list.length} lịch hẹn${cancelledCount ? ` (đã ẩn ${cancelledCount} lịch hủy)` : ''}.`,
      cards: list.length ? [{
        title: `Lịch của tôi · ${date}`,
        rows: list.map((a) => ({
          label: `${vnTimeString(a.startAt)} · ${a.customer.fullName}`,
          value: APPT_STATUS_VI[a.status] ?? a.status,
          tone: a.status === 'IN_SERVICE' ? 'ok' : a.status === 'LATE' || a.status === 'NO_SHOW' ? 'bad' : 'info',
        })),
      }] : undefined,
      links: [{ label: 'Mở Ngày của tôi', to: '/ngay-cua-toi' }],
    });
  }

  async confirm(dto: AssistantConfirmDto, user: AuthUser): Promise<AssistantResponse> {
    const started = Date.now();
    const isDesk = DESK_ROLES.includes(user.role);
    const isOwner = user.role === Role.OWNER;
    const { actionType, payload } = dto;

    if (actionType === 'CREATE_APPOINTMENT') {
      if (!isDesk) throw new ForbiddenException('Không có quyền đặt lịch hộ khách');
      const created = await this.appointments.create(
        {
          date: String(payload.date),
          time: String(payload.time),
          serviceIds: Array.isArray(payload.serviceIds) ? payload.serviceIds.map(Number) : [],
          stylistId: payload.stylistId ? Number(payload.stylistId) : null,
          branchId: branchScope(user, payload.branchId ? Number(payload.branchId) : null),
          customer: payload.customer,
          note: 'Tạo qua Trợ lý Atelier',
        },
        user,
      );
      return {
        reply: `Đã tạo lịch ${created.code} cho ${created.customer.fullName} lúc ${vnTimeString(created.startAt)}.`,
        mode: 'fast',
        elapsedMs: Date.now() - started,
        links: [{ label: 'Mở Lịch hôm nay', to: '/lich-hom-nay' }],
      };
    }

    if (actionType === 'CHECK_IN') {
      if (!isDesk) throw new ForbiddenException('Không có quyền check-in khách');
      const id = Number(payload.appointmentId);
      if (!Number.isInteger(id) || id <= 0) throw new BadRequestException('Mã lịch không hợp lệ');
      const session = await this.appointments.checkIn(id, user, payload.stylistId ? Number(payload.stylistId) : null);
      return {
        reply: `Đã check-in xong · Phiên ${session.code}${session.chair ? ` · Ghế ${session.chair}` : ''}.`,
        mode: 'fast',
        elapsedMs: Date.now() - started,
        links: [{ label: 'Mở phiên phục vụ', to: '/phuc-vu' }],
      };
    }

    if (actionType === 'APPROVE_LEAVE') {
      if (!isOwner) throw new ForbiddenException('Chỉ chủ salon mới duyệt nghỉ phép');
      const id = Number(payload.id);
      if (!Number.isInteger(id) || id <= 0) throw new BadRequestException('Mã đơn nghỉ không hợp lệ');
      const res = await this.employees.approveLeave(id, { note: 'Duyệt qua Trợ lý Atelier' }, user);
      return {
        reply: `Đã duyệt đơn nghỉ của ${res.request.employee.fullName} (${res.request.date})${res.rearranged.length ? ` · đã xếp lại ${res.rearranged.length} lịch hẹn.` : '.'}`,
        mode: 'fast',
        elapsedMs: Date.now() - started,
        links: [{ label: 'Mở Ca làm việc', to: '/ca-lam' }],
      };
    }

    if (actionType === 'REJECT_LEAVE') {
      if (!isOwner) throw new ForbiddenException('Chỉ chủ salon mới từ chối nghỉ phép');
      const id = Number(payload.id);
      if (!Number.isInteger(id) || id <= 0) throw new BadRequestException('Mã đơn nghỉ không hợp lệ');
      const res = await this.employees.rejectLeave(id, { note: 'Từ chối qua Trợ lý Atelier' }, user);
      return {
        reply: `Đã từ chối đơn nghỉ của ${res.employee.fullName} (${res.date}).`,
        mode: 'fast',
        elapsedMs: Date.now() - started,
        links: [{ label: 'Mở Ca làm việc', to: '/ca-lam' }],
      };
    }

    throw new BadRequestException('Loại thao tác không được hỗ trợ');
  }
}

@ApiTags('assistant')
@Controller('assistant')
export class AssistantController {
  constructor(private readonly svc: AssistantService) {}

  @Roles(...STAFF_ROLES)
  @Get('meta')
  meta(@CurrentUser() u: AuthUser) {
    return this.svc.meta(u);
  }

  @Roles(...STAFF_ROLES)
  @Post('query')
  query(@Body() dto: AssistantQueryDto, @CurrentUser() u: AuthUser) {
    return this.svc.query(dto, u);
  }

  @Roles(...STAFF_ROLES)
  @Post('confirm')
  confirm(@Body() dto: AssistantConfirmDto, @CurrentUser() u: AuthUser) {
    return this.svc.confirm(dto, u);
  }
}

@Module({
  imports: [AppointmentsModule, ReportsModule, InventoryModule, EmployeesModule, SessionsModule, CustomersModule],
  controllers: [AssistantController],
  providers: [AssistantService],
})
export class AssistantModule {}
