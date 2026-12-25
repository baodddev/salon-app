import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { InjectDataSource, TypeOrmModule } from '@nestjs/typeorm';
import { ApiTags, PartialType } from '@nestjs/swagger';
import { IsDateString, IsEnum, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { DataSource, EntityManager, In, MoreThan, Raw } from 'typeorm';
import { AppointmentsModule } from '../appointments/appointments.module';
import { AppointmentsService } from '../appointments/appointments.service';
import { AppointmentItem } from '../appointments/appointment.entities';
import { Customer } from '../customers/customer.entity';
import { Employee } from '../employees/employee.entities';
import { entityRef } from '../common/value-objects';
import { AuditLog, Complaint, ComplaintHistory, Consultation, Equipment, ExpenseRecord, MaintenanceRecord } from './operations.entities';
import { Invoice } from '../billing/billing.entities';
import { BranchesService } from '../branches/branches.module';
import { AuthUser, BranchOf, CurrentUser, Roles } from '../common/auth.decorators';
import { assertBranch, branchScope } from '../common/branch-scope';
import { BLOCKING_STATUSES, ComplaintStatus, ConsultationResult, DESK_ROLES, EQUIPMENT_KINDS, EquipmentStatus, Role, STAFF_ROLES } from '../common/enums';
import { BusinessRuleError } from '../common/business.error';
import { AuditService, CodeService } from '../common/shared.services';
import { addMinutes, isValidVnDate, vnDateString, vnDayRange, vnTimeString } from '../common/time';

export class ComplaintDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty() @MaxLength(200) subject: string;
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty() content: string;
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) customerId?: number;
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) invoiceId?: number;
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) branchId?: number;
}

export class ComplaintUpdateDto {
  @IsOptional() @IsEnum(ComplaintStatus, { message: '$property phải là giá trị hợp lệ' }) status?: ComplaintStatus;
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) assigneeId?: number;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) note?: string;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) resolution?: string;
}

export class EquipmentDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) code: string;
  @IsString({ message: '$property phải là chuỗi ký tự' }) name: string;
  /** Chi nhánh sở hữu thiết bị; bỏ trống = chi nhánh của người tạo. */
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) branchId?: number;
  @IsOptional() @IsIn(Object.keys(EQUIPMENT_KINDS), { message: '$property phải là một trong các giá trị cho phép' }) kind?: string;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) location?: string;
  @IsOptional() @IsDateString({}, { message: '$property phải là ngày hợp lệ theo chuẩn ISO' }) purchaseDate?: string;
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) @Min(0, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) cost?: number;
  @IsOptional() @IsEnum(EquipmentStatus, { message: '$property phải là giá trị hợp lệ' }) status?: EquipmentStatus;
}

export class UpdateEquipmentDto extends PartialType(EquipmentDto) {}

export class MaintenanceDto {
  @IsDateString({}, { message: '$property phải là ngày hợp lệ theo chuẩn ISO' }) date: string;
  @IsString({ message: '$property phải là chuỗi ký tự' }) description: string;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(0, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) cost: number;
  @IsOptional() @IsEnum(EquipmentStatus, { message: '$property phải là giá trị hợp lệ' }) newStatus?: EquipmentStatus;
}

export class ExpenseDto {
  @IsDateString({}, { message: '$property phải là ngày hợp lệ theo chuẩn ISO' }) date: string;
  /** Chi nhánh hạch toán khoản chi; bỏ trống = chi nhánh của người ghi. */
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) branchId?: number;
  @IsIn(['ĐIỆN NƯỚC', 'VẬT TƯ', 'SỬA CHỮA', 'MẶT BẰNG', 'KHÁC']) category: string;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(0, { message: 'Số tiền không được âm (BR-06)' }) @Max(1_000_000_000) amount: number;
  @IsString({ message: '$property phải là chuỗi ký tự' }) content: string;
}

export class UpdateExpenseDto extends PartialType(ExpenseDto) {}

export class ConsultationDto {
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) customerId?: number;
  @IsString({ message: '$property phải là chuỗi ký tự' }) needs: string;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) hairCondition?: string;
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) @Min(0, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) budget?: number;
  @IsString({ message: '$property phải là chuỗi ký tự' }) proposal: string;
  @IsEnum(ConsultationResult, { message: '$property phải là giá trị hợp lệ' }) result: ConsultationResult;
}

const COMPLAINT_FLOW: Record<ComplaintStatus, ComplaintStatus[]> = {
  [ComplaintStatus.RECEIVED]: [ComplaintStatus.IN_PROGRESS, ComplaintStatus.RESOLVED],
  [ComplaintStatus.IN_PROGRESS]: [ComplaintStatus.WAITING_CUSTOMER, ComplaintStatus.RESOLVED],
  [ComplaintStatus.WAITING_CUSTOMER]: [ComplaintStatus.IN_PROGRESS, ComplaintStatus.RESOLVED],
  [ComplaintStatus.RESOLVED]: [ComplaintStatus.CLOSED, ComplaintStatus.IN_PROGRESS],
  [ComplaintStatus.CLOSED]: [],
};

@Injectable()
export class OperationsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly codes: CodeService,
    private readonly audit: AuditService,
    private readonly branches: BranchesService,
    private readonly appts: AppointmentsService,
  ) {}

  // ---- Khiếu nại
  listComplaints(status?: ComplaintStatus, branchId?: number | null) {
    if (status && !Object.values(ComplaintStatus).includes(status)) throw new BadRequestException('Trạng thái khiếu nại không hợp lệ');
    return this.ds.manager.find(Complaint, {
      where: { ...(status ? { status } : {}), ...(branchId ? { branch: { id: branchId } } : {}) },
      relations: { invoice: true, history: true },
      order: { createdAt: 'DESC' },
    });
  }

  listMyComplaints(customerId: number) {
    return this.ds.manager.find(Complaint, {
      where: { customer: { id: customerId } },
      relations: { invoice: true, history: true },
      order: { createdAt: 'DESC' },
    });
  }

  async createComplaint(dto: ComplaintDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const customerId = user.role === Role.CUSTOMER ? user.customerId : dto.customerId;
      if (customerId && !(await m.existsBy(Customer, { id: customerId }))) throw new NotFoundException('Không tìm thấy khách hàng');
      let invoice: Invoice | null = null;
      if (dto.invoiceId) {
        invoice = await m.findOneBy(Invoice, { id: dto.invoiceId });
        if (!invoice) throw new NotFoundException('Không tìm thấy hóa đơn');
        if (user.role === Role.CUSTOMER && invoice.customer?.id !== user.customerId) throw new ForbiddenException('Hóa đơn không thuộc về bạn');
        if (user.role !== Role.CUSTOMER) assertBranch(user, invoice.branch?.id);
        if (customerId && invoice.customer?.id !== customerId) throw new BusinessRuleError('INPUT', 'Hóa đơn không thuộc khách hàng này');
      }
      const branch = invoice?.branch ?? await this.branches.resolve(user.role === Role.CUSTOMER ? dto.branchId : branchScope(user, dto.branchId), user.employeeId, m);
      const c = m.create(Complaint, {
        code: await this.codes.next('PH', m, 3),
        branch,
        subject: dto.subject.trim(),
        content: dto.content,
        customer: customerId ? entityRef<Customer>(customerId) : null,
        invoice,
        receivedBy: user.employeeId ? entityRef<Employee>(user.employeeId) : null,
        history: [m.create(ComplaintHistory, { status: ComplaintStatus.RECEIVED, note: 'Tiếp nhận', actorName: user.name })],
      });
      const saved = await m.save(c);
      return m.findOneOrFail(Complaint, { where: { id: saved.id }, relations: { invoice: true, history: true } });
    });
  }

  async updateComplaint(id: number, dto: ComplaintUpdateDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      await m.query('SELECT id FROM complaints WHERE id = $1 FOR UPDATE', [id]);
      const c = await m.findOne(Complaint, { where: { id }, relations: { history: true } });
      if (!c) throw new NotFoundException('Không tìm thấy khiếu nại');
      assertBranch(user, c.branch?.id);
      if (c.status === ComplaintStatus.CLOSED) throw new BusinessRuleError('BR-13', 'Khiếu nại đã đóng, không thể chỉnh sửa thêm');
      if (dto.status && dto.status !== c.status) {
        if (!COMPLAINT_FLOW[c.status].includes(dto.status)) throw new BusinessRuleError('BR-13', `Không thể chuyển ${c.status} → ${dto.status}`);
        if (dto.status === ComplaintStatus.RESOLVED && !(dto.resolution ?? c.resolution)) throw new BusinessRuleError('BR-13', 'Cần ghi kết quả giải quyết');
        if (c.status === ComplaintStatus.RESOLVED && dto.status === ComplaintStatus.IN_PROGRESS && !dto.resolution) {
          c.resolution = null;
        }
        c.status = dto.status;
      }
      if (dto.assigneeId) {
        if (!(await m.existsBy(Employee, { id: dto.assigneeId }))) throw new NotFoundException('Không tìm thấy người xử lý');
        c.assignee = entityRef<Employee>(dto.assigneeId);
      }
      if (dto.resolution !== undefined) c.resolution = dto.resolution;
      c.history.push(m.create(ComplaintHistory, { status: c.status, note: dto.note ?? (dto.assigneeId ? 'Phân công xử lý' : null), actorName: user.name }));
      await m.save(c);
      return m.findOneOrFail(Complaint, { where: { id }, relations: { invoice: true, history: true } });
    });
  }

  // ---- Thiết bị
  listEquipment(branchId?: number | null) {
    return this.ds.manager.find(Equipment, {
      where: branchId ? { branch: { id: branchId } } : {},
      relations: { maintenance: true },
      order: { code: 'ASC' },
    });
  }

  /**
   * Lịch tương lai cần loại máy `kind` mà số máy dùng được không đủ chạy cùng lúc (sau khi máy hỏng/bảo trì).
   * Chỉ cảnh báo; lễ tân liên hệ khách để dời lịch hoặc sửa máy kịp.
   */
  private async equipmentConflicts(m: EntityManager, kind: string | null, branchId: number | null) {
    if (!kind) return [];
    const units = await m.countBy(Equipment, { kind, status: EquipmentStatus.IN_USE, ...(branchId ? { branch: { id: branchId } } : {}) });
    const items = (await m.find(AppointmentItem, {
      where: { endAt: MoreThan(new Date()), appointment: { status: In(BLOCKING_STATUSES), ...(branchId ? { branch: { id: branchId } } : {}) } },
      relations: { appointment: true },
      order: { startAt: 'ASC' },
    })).filter((i) => i.service.requiredEquipment === kind);
    const hit = new Map<number, { id: number; code: string; startAt: Date; customer: string }>();
    // Số lịch dùng cùng loại máy tại một thời điểm vượt số máy dùng được → cần dời lịch.
    for (const i of items) {
      const concurrent = items.filter((j) => j.startAt <= i.startAt && j.endAt > i.startAt).length;
      if (concurrent > units) hit.set(i.appointment.id, { id: i.appointment.id, code: i.appointment.code, startAt: i.appointment.startAt, customer: i.appointment.customer.fullName });
    }
    // Kèm giờ trống gần nhất để lễ tân gọi khách dời lịch (SL-12).
    return Promise.all([...hit.values()].map(async (x) => ({ ...x, suggestedSlot: await this.appts.suggestSlot(x.id, m) })));
  }

  async saveEquipment(dto: Partial<EquipmentDto>, user: AuthUser, id?: number) {
    return this.ds.transaction(async (m) => {
      const { branchId, ...rest } = dto;
      let e: Equipment;
      if (id) {
        await m.query('SELECT id FROM equipment WHERE id = $1 FOR UPDATE', [id]);
        const found = await m.findOne(Equipment, { where: { id } });
        if (!found) throw new NotFoundException('Không tìm thấy thiết bị');
        if (found.status === EquipmentStatus.RETIRED && rest.status === EquipmentStatus.IN_USE) {
          throw new BusinessRuleError('EQUIPMENT', 'Thiết bị đã thanh lý không thể đưa lại vào sử dụng');
        }
        e = found;
      } else {
        e = m.create(Equipment, { branch: await this.branches.resolve(branchId, user.employeeId, m) });
      }
      if (id && branchId) e.branch = await this.branches.get(branchId, m);
      const before = id ? { kind: e.kind, status: e.status, name: e.name } : null;
      Object.assign(e, rest);
      const saved = await m.save(e);
      const affected = await this.equipmentConflicts(m, saved.kind, saved.branch?.id ?? null);
      await this.audit.log(
        user, id ? 'EQUIPMENT_UPDATE' : 'EQUIPMENT_CREATE', 'Equipment', saved.id,
        `${id ? 'Cập nhật' : 'Thêm'} thiết bị ${saved.code} ${saved.name} (${saved.status})${affected.length ? ` — ${affected.length} lịch thiếu máy, đã đề xuất giờ dời` : ''}`,
        before, affected.length ? { ...dto, affectedAppointments: affected } : dto, m,
      );
      return Object.assign(saved, { affectedAppointments: affected });
    });
  }

  async addMaintenance(id: number, dto: MaintenanceDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      await m.query('SELECT id FROM equipment WHERE id = $1 FOR UPDATE', [id]);
      const e = await m.findOne(Equipment, { where: { id } });
      if (!e) throw new NotFoundException('Không tìm thấy thiết bị');
      const before = e.status;
      await m.save(m.create(MaintenanceRecord, { equipment: e, date: dto.date, description: dto.description, cost: dto.cost }));
      if (dto.newStatus) e.status = dto.newStatus;
      await m.save(e);
      if (dto.cost > 0) {
        await m.save(m.create(ExpenseRecord, { date: dto.date, category: 'SỬA CHỮA', amount: dto.cost, content: `Bảo trì ${e.code} ${e.name}: ${dto.description}`, branch: e.branch ?? (await this.branches.defaultBranch(m)), recordedBy: user.employeeId ? entityRef<Employee>(user.employeeId) : null }));
      }
      const affected = await this.equipmentConflicts(m, e.kind, e.branch?.id ?? null);
      await this.audit.log(user, 'EQUIPMENT_MAINTENANCE', 'Equipment', id, `Bảo trì ${e.code}: ${dto.description} (${dto.cost}đ)${before !== e.status ? `, ${before} → ${e.status}` : ''}${affected.length ? ` — ${affected.length} lịch thiếu máy` : ''}`, null, null, m);
      return Object.assign(await m.findOneOrFail(Equipment, { where: { id }, relations: { maintenance: true } }), { affectedAppointments: affected });
    });
  }

  // ---- Chi phí
  listExpenses(from?: string, to?: string) {
    if (from && !isValidVnDate(from)) throw new BadRequestException('Ngày bắt đầu không hợp lệ (YYYY-MM-DD)');
    if (to && !isValidVnDate(to)) throw new BadRequestException('Ngày kết thúc không hợp lệ (YYYY-MM-DD)');
    const qb = this.ds.manager.createQueryBuilder(ExpenseRecord, 'x').leftJoinAndSelect('x.recordedBy', 'e').orderBy('x.date', 'DESC');
    if (from) qb.andWhere('x.date >= :from', { from });
    if (to) qb.andWhere('x.date <= :to', { to });
    return qb.getMany();
  }

  async saveExpense(dto: Partial<ExpenseDto>, user: AuthUser, id?: number) {
    return this.ds.transaction(async (m) => {
      const { branchId, ...rest } = dto;
      let x: ExpenseRecord;
      if (id) {
        const found = await m.findOneBy(ExpenseRecord, { id });
        if (!found) throw new NotFoundException('Không tìm thấy khoản chi');
        x = found;
      } else {
        x = m.create(ExpenseRecord, { branch: await this.branches.resolve(branchId, user.employeeId, m), recordedBy: user.employeeId ? entityRef<Employee>(user.employeeId) : null });
      }
      const before = id ? { ...x } : null;
      Object.assign(x, rest);
      if (id && branchId) x.branch = await this.branches.get(branchId, m);
      const saved = await m.save(ExpenseRecord, x);
      await this.audit.log(user, id ? 'EXPENSE_UPDATE' : 'EXPENSE_CREATE', 'ExpenseRecord', saved.id, `${id ? 'Sửa' : 'Ghi'} khoản chi ${saved.content} (${saved.amount}đ)`, before, saved, m);
      return saved;
    });
  }

  // ---- Tư vấn
  /** Quầy chỉ xem chi nhánh mình; stylist chỉ xem phiếu do chính mình lập (SRS §22, SL-08). */
  listConsultations(customerId?: number, consultantId?: number, branchId?: number | null) {
    return this.ds.manager.find(Consultation, {
      where: {
        ...(customerId ? { customer: { id: customerId } } : {}),
        ...(consultantId ? { consultant: { id: consultantId } } : {}),
        ...(branchId ? { branch: { id: branchId } } : {}),
      },
      order: { createdAt: 'DESC' },
      take: 100,
    });
  }

  async createConsultation(dto: ConsultationDto, user: AuthUser) {
    if (!user.employeeId) throw new ForbiddenException('Tài khoản chưa gắn hồ sơ nhân viên');
    const { customerId, ...rest } = dto;
    if (customerId && !(await this.ds.manager.existsBy(Customer, { id: customerId }))) throw new NotFoundException('Không tìm thấy khách hàng');
    const branch = await this.branches.resolve(user.branchId, user.employeeId);
    return this.ds.manager.save(this.ds.manager.create(Consultation, { ...rest, branch, customer: customerId ? entityRef<Customer>(customerId) : null, consultant: entityRef<Employee>(user.employeeId!) }));
  }

  // ---- Thông báo popup: suy ra từ lịch hẹn / giao dịch thay đổi sau mốc `since`.
  // Client poll định kỳ và khử trùng theo `key`, nên không cần bảng thông báo riêng.
  async notifications(sinceQ: string | undefined, user: AuthUser, branchId?: string) {
    const [{ now }] = await this.ds.query('SELECT now() AS now');
    const since = sinceQ ? new Date(sinceQ) : null;
    if (!since || isNaN(since.getTime())) return { now, items: [] };
    const from = new Date(Math.max(since.getTime(), Date.now() - 24 * 3600_000));
    const desk = DESK_ROLES.includes(user.role);
    const customer = user.role === Role.CUSTOMER;
    const deskBranch = desk ? branchScope(user, branchId) : null;
    if (desk && user.role !== Role.OWNER && !deskBranch) return { now, items: [] };
    const fmt = (d: Date) => `${vnTimeString(d)} ${vnDateString(d).split('-').reverse().join('/')}`;
    const money = (v: unknown) => `${Number(v).toLocaleString('vi-VN')} ₫`;

    // Khách và thợ thấy lịch liên quan đến mình, quầy thấy lịch của chi nhánh.
    const params: unknown[] = [from, customer ? ['CANCELLED', 'CONFIRMED'] : ['CANCELLED']];
    let scope = '';
    if (customer) {
      params.push(user.customerId);
      scope = 'AND a."customerId" = $3';
    } else if (!desk) {
      params.push(user.employeeId);
      scope = 'AND EXISTS (SELECT 1 FROM appointment_items i WHERE i."appointmentId" = a.id AND $3 IN (i."leadStylistId", i."assistantId"))';
    } else if (deskBranch) {
      params.push(deskBranch);
      scope = 'AND a."branchId" = $3';
    }
    const appts = await this.ds.query(
      `SELECT a.id, a.code, a."startAt", a.status, a."statusReason", a."createdAt" >= $1 AS "isNew", c."fullName",
              a."updatedAt" >= $1 AS "changed", COALESCE(a."remindedAt" >= $1, false) AS "reminded"
       FROM appointments a JOIN customers c ON c.id = a."customerId"
       WHERE a.source <> 'WALK_IN'
         AND ((a."updatedAt" >= $1 AND (a."createdAt" >= $1 OR a.status::text = ANY($2::text[])))${customer ? ' OR a."remindedAt" >= $1' : ''})
         ${scope}
       ORDER BY a."updatedAt"`,
      params,
    );
    const items: { key: string; tone: 'ok' | 'bad' | 'warn' | 'info'; title: string; body: string; invoiceId?: number }[] = [];
    for (const a of appts) {
      const who = customer ? '' : ` · ${a.fullName}`;
      if (a.reminded && (a.status === 'BOOKED' || a.status === 'CONFIRMED')) {
        items.push({ key: `appt-${a.id}-remind-${new Date(a.startAt).getTime()}`, tone: 'warn', title: 'Nhắc lịch hẹn sắp tới', body: `${a.code} · ${fmt(a.startAt)}` });
      }
      if (!a.changed) continue;
      if (a.status === 'CANCELLED') {
        items.push({ key: `appt-${a.id}-cancel`, tone: 'bad', title: 'Lịch hẹn đã hủy', body: `${a.code}${who} · ${fmt(a.startAt)}${a.statusReason ? ` — ${a.statusReason}` : ''}` });
      } else if (a.isNew) {
        items.push({ key: `appt-${a.id}-new`, tone: 'info', title: customer ? 'Đã đặt lịch' : 'Có lịch hẹn mới', body: `${a.code}${who} · ${fmt(a.startAt)}` });
      } else if (a.status === 'CONFIRMED') {
        items.push({ key: `appt-${a.id}-confirm`, tone: 'ok', title: 'Salon đã xác nhận lịch', body: `${a.code} · ${fmt(a.startAt)}` });
      }
    }

    // Trạng thái thanh toán theo khách hoặc chi nhánh quầy (FR-31).
    if (desk || customer) {
      const pays = await this.ds.query(
        `SELECT p.id, p.status, p.amount, p.method, i.id "invoiceId", i.code
         FROM payments p JOIN invoices i ON i.id = p."invoiceId"
         WHERE p."updatedAt" >= $1 AND p.status <> 'INITIATED'
         ${customer ? 'AND i."customerId" = $2' : deskBranch ? 'AND i."branchId" = $2' : ''}
         ORDER BY p."updatedAt"`,
        customer ? [from, user.customerId] : deskBranch ? [from, deskBranch] : [from],
      );
      const PAY = {
        PROCESSING: { tone: 'warn', title: 'Giao dịch chờ xác nhận' },
        SUCCEEDED: { tone: 'ok', title: 'Giao dịch thành công' },
        FAILED: { tone: 'bad', title: 'Giao dịch thất bại' },
        CANCELLED: { tone: 'bad', title: 'Giao dịch đã hủy' },
      } as const;
      for (const p of pays) {
        const s = PAY[p.status as keyof typeof PAY];
        if (!s) continue;
        const method = p.method === 'CASH' ? 'Tiền mặt' : p.method === 'DEPOSIT' ? 'Tiền cọc' : p.method === 'REFUND' ? 'Hoàn tiền' : 'Chuyển khoản';
        items.push({ key: `pay-${p.id}-${p.status}`, ...s, body: `Hóa đơn ${p.code} · ${method} ${money(p.amount)}`, invoiceId: p.invoiceId });
      }
    }
    return { now, items };
  }

  // ---- Nhật ký
  /** Lọc theo thực thể và khoảng ngày (giờ VN), phân trang bằng limit/offset. */
  auditLogs(q: { entity?: string; from?: string; to?: string; limit?: number; offset?: number }) {
    if (q.from && !isValidVnDate(q.from)) throw new BadRequestException('Ngày bắt đầu không hợp lệ (YYYY-MM-DD)');
    if (q.to && !isValidVnDate(q.to)) throw new BadRequestException('Ngày kết thúc không hợp lệ (YYYY-MM-DD)');
    if (q.limit !== undefined && (!Number.isInteger(q.limit) || q.limit < 1)) throw new BadRequestException('limit không hợp lệ');
    if (q.offset !== undefined && (!Number.isInteger(q.offset) || q.offset < 0)) throw new BadRequestException('offset không hợp lệ');
    const fromDate = q.from ? vnDayRange(q.from).from : new Date(0);
    const toDate = q.to ? vnDayRange(q.to).to : addMinutes(new Date(), 1);
    const range = q.from || q.to ? { createdAt: Raw((col) => `${col} >= :from AND ${col} < :to`, { from: fromDate, to: toDate }) } : {};
    return this.ds.manager.find(AuditLog, {
      where: { ...(q.entity ? { entity: q.entity } : {}), ...range },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: Math.min(q.limit ?? 200, 500),
      skip: q.offset ?? 0,
    });
  }
}

@ApiTags('operations')
@Controller()
export class OperationsController {
  constructor(private readonly svc: OperationsService) {}

  @Roles(Role.OWNER, Role.RECEPTIONIST) @Get('complaints')
  complaints(@CurrentUser() u: AuthUser, @Query('status') status?: ComplaintStatus, @Query('branchId') branchId?: string) {
    return this.svc.listComplaints(status, branchScope(u, branchId));
  }

  @Roles(Role.CUSTOMER) @Get('complaints/mine')
  myComplaints(@CurrentUser() u: AuthUser) {
    return this.svc.listMyComplaints(u.customerId!);
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST, Role.CUSTOMER) @Post('complaints')
  createComplaint(@Body() dto: ComplaintDto, @CurrentUser() u: AuthUser) {
    return this.svc.createComplaint(dto, u);
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST) @Patch('complaints/:id')
  updateComplaint(@Param('id', ParseIntPipe) id: number, @Body() dto: ComplaintUpdateDto, @CurrentUser() u: AuthUser) {
    return this.svc.updateComplaint(id, dto, u);
  }

  @Roles(...STAFF_ROLES) @Get('equipment')
  equipment(@CurrentUser() u: AuthUser, @Query('branchId') branchId?: string) {
    return this.svc.listEquipment(branchScope(u, branchId));
  }

  @Roles(Role.OWNER) @Post('equipment')
  createEquipment(@Body() dto: EquipmentDto, @CurrentUser() u: AuthUser) {
    return this.svc.saveEquipment(dto, u);
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST) @BranchOf('equipment') @Patch('equipment/:id')
  updateEquipment(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateEquipmentDto, @CurrentUser() u: AuthUser) {
    branchScope(u, dto.branchId); // không cho nhân viên chuyển thiết bị sang chi nhánh khác
    return this.svc.saveEquipment(dto, u, id);
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST) @BranchOf('equipment') @Post('equipment/:id/maintenance')
  maintenance(@Param('id', ParseIntPipe) id: number, @Body() dto: MaintenanceDto, @CurrentUser() u: AuthUser) {
    return this.svc.addMaintenance(id, dto, u);
  }

  @Roles(Role.OWNER) @Get('expenses')
  expenses(@Query('from') from?: string, @Query('to') to?: string) {
    return this.svc.listExpenses(from, to);
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST) @Post('expenses')
  createExpense(@Body() dto: ExpenseDto, @CurrentUser() u: AuthUser) {
    return this.svc.saveExpense({ ...dto, branchId: branchScope(u, dto.branchId) ?? undefined }, u);
  }

  /** BR-16: chỉ chủ salon được sửa khoản chi đã ghi nhận. */
  @Roles(Role.OWNER) @Patch('expenses/:id')
  updateExpense(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateExpenseDto, @CurrentUser() u: AuthUser) {
    return this.svc.saveExpense(dto, u, id);
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST, Role.STYLIST) @Get('consultations')
  consultations(@CurrentUser() u: AuthUser, @Query('customerId', new ParseIntPipe({ optional: true })) customerId?: number, @Query('branchId') branchId?: string) {
    return this.svc.listConsultations(
      customerId,
      u.role === Role.STYLIST ? u.employeeId! : undefined,
      branchScope(u, branchId),
    );
  }

  @Roles(Role.CUSTOMER) @Get('consultations/mine')
  async myConsultations(@CurrentUser() u: AuthUser) {
    if (!u.customerId) return [];
    const list = await this.svc.listConsultations(u.customerId);
    return list.map(({ customer, consultant, ...c }) => ({ ...c, consultant: { fullName: consultant?.fullName ?? '—' } }));
  }

  @Roles(...STAFF_ROLES, Role.CUSTOMER) @Get('notifications')
  notifications(@Query('since') since: string | undefined, @CurrentUser() u: AuthUser, @Query('branchId') branchId?: string) {
    return this.svc.notifications(since, u, branchId);
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST, Role.STYLIST) @Post('consultations')
  createConsultation(@Body() dto: ConsultationDto, @CurrentUser() u: AuthUser) {
    return this.svc.createConsultation(dto, u);
  }

  @Roles(Role.OWNER, Role.DEV) @Get('audit-logs')
  audit(@Query('entity') entity?: string, @Query('from') from?: string, @Query('to') to?: string, @Query('limit') limit?: string, @Query('offset') offset?: string) {
    return this.svc.auditLogs({ entity, from, to, limit: limit ? Number(limit) : undefined, offset: offset ? Number(offset) : undefined });
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Complaint, ComplaintHistory, Equipment, MaintenanceRecord, ExpenseRecord, Consultation, AuditLog]), AppointmentsModule],
  controllers: [OperationsController],
  providers: [OperationsService],
})
export class OperationsModule {}
