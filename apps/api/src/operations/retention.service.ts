import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';
import { RecallTask, RecallTaskStatus, WaitlistEntry, WaitlistStatus } from './retention.entities';
import { Branch } from '../branches/branch.entity';
import { Customer } from '../customers/customer.entity';
import { Employee } from '../employees/employee.entities';
import { SalonService } from '../catalog/service.entity';
import { BranchesService } from '../branches/branches.module';
import { DeskEvents } from '../realtime/realtime.module';
import { AuthUser } from '../common/auth.decorators';
import { assertBranch } from '../common/branch-scope';
import { BusinessRuleError } from '../common/business.error';
import { AuditService } from '../common/shared.services';
import { entityRef } from '../common/value-objects';
import { vnDateString } from '../common/time';

/** Chọn mục waitlist phù hợp nhất khi có slot vừa mở lại (ưu tiên trùng dịch vụ và đến sớm hơn). */
export function pickBestWaitlistMatch(
  entries: Pick<WaitlistEntry, 'id' | 'serviceIds' | 'stylistId' | 'createdAt'>[],
  freedServiceIds: number[],
  freedStylistId?: number | null,
): number | null {
  if (!entries.length) return null;
  const freedSet = new Set(freedServiceIds);
  const ranked = [...entries].sort((a, b) => {
    const aSvc = (a.serviceIds ?? []).some((id) => freedSet.has(id)) ? 1 : 0;
    const bSvc = (b.serviceIds ?? []).some((id) => freedSet.has(id)) ? 1 : 0;
    if (bSvc !== aSvc) return bSvc - aSvc;
    const aSty = !a.stylistId || a.stylistId === freedStylistId ? 1 : 0;
    const bSty = !b.stylistId || b.stylistId === freedStylistId ? 1 : 0;
    if (bSty !== aSty) return bSty - aSty;
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  });
  return ranked[0]?.id ?? null;
}

@Injectable()
export class RetentionService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly branches: BranchesService,
    private readonly audit: AuditService,
    private readonly deskEvents: DeskEvents,
  ) {}

  // ---------------------------------------------------------------- Chăm sóc khách quay lại chủ động (RecallTask)

  async listRecalls(branchId?: number | null, status?: RecallTaskStatus) {
    return this.ds.getRepository(RecallTask).find({
      where: {
        ...(branchId ? { branch: { id: branchId } } : {}),
        ...(status ? { status } : {}),
      },
      order: { dueDate: 'ASC', id: 'ASC' },
      take: 100,
    });
  }

  /**
   * Sinh tác vụ chăm sóc từ:
   * 1) Hóa đơn đã thanh toán của dịch vụ có `recallDays > 0`
   * 2) Hồ sơ công thức màu gần nhất có `nextTouchUpWeeks > 0`
   */
  async generateRecalls(branchId: number | null, user: AuthUser, horizonDays = 14) {
    const today = vnDateString(new Date());
    const horizon = new Date(Date.parse(`${today}T00:00:00Z`) + horizonDays * 86400000).toISOString().slice(0, 10);
    return this.ds.transaction(async (m) => {
      let created = 0;
      const formulaRows: { customerId: number; branchId: number | null; targetShade: string | null; dueDate: string }[] = await m.query(
        `SELECT DISTINCT ON (hf."customerId")
            hf."customerId", hf."branchId", hf."targetShade",
            to_char((hf."recordedAt" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + (hf."nextTouchUpWeeks" * 7), 'YYYY-MM-DD') AS "dueDate"
           FROM hair_formula_records hf
           JOIN customers c ON c.id = hf."customerId"
          WHERE hf."nextTouchUpWeeks" IS NOT NULL
            AND NOT c."isAnonymous" AND c."anonymizedAt" IS NULL
            AND ($1::int IS NULL OR hf."branchId" = $1)
          ORDER BY hf."customerId", hf."recordedAt" DESC`,
        [branchId],
      );
      for (const r of formulaRows) {
        if (r.dueDate > horizon) continue;
        const exists = await m.existsBy(RecallTask, {
          customer: { id: r.customerId },
          status: In([RecallTaskStatus.PENDING, RecallTaskStatus.CALLED]),
          dueDate: r.dueDate,
        });
        if (exists) continue;
        await m.save(m.create(RecallTask, {
          customer: entityRef<Customer>(r.customerId),
          branch: r.branchId ? entityRef<Branch>(r.branchId) : null,
          service: null,
          dueDate: r.dueDate,
          reason: `Nhắc dặm chân / chăm sóc lại${r.targetShade ? ` (${r.targetShade})` : ''}`,
          status: RecallTaskStatus.PENDING,
        }));
        created++;
      }

      const svcRows: { customerId: number; branchId: number | null; serviceId: number; serviceName: string; dueDate: string }[] = await m.query(
        `SELECT DISTINCT ON (i."customerId", s.id)
            i."customerId", i."branchId", s.id AS "serviceId", s.name AS "serviceName",
            to_char((i."paidAt" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + s."recallDays", 'YYYY-MM-DD') AS "dueDate"
           FROM invoices i
           JOIN customers c ON c.id = i."customerId"
           JOIN invoice_items ii ON ii."invoiceId" = i.id AND ii.type = 'SERVICE'
           JOIN service_session_items ssi ON ssi.id = ii."refId"
           JOIN services s ON s.id = ssi."serviceId"
          WHERE i.status = 'PAID' AND i."paidAt" IS NOT NULL
            AND s."recallDays" IS NOT NULL AND s."recallDays" > 0
            AND NOT c."isAnonymous" AND c."anonymizedAt" IS NULL
            AND ($1::int IS NULL OR i."branchId" = $1)
          ORDER BY i."customerId", s.id, i."paidAt" DESC`,
        [branchId],
      );
      for (const r of svcRows) {
        if (r.dueDate > horizon) continue;
        const exists = await m.existsBy(RecallTask, {
          customer: { id: r.customerId },
          service: { id: r.serviceId },
          status: In([RecallTaskStatus.PENDING, RecallTaskStatus.CALLED]),
        });
        if (exists) continue;
        await m.save(m.create(RecallTask, {
          customer: entityRef<Customer>(r.customerId),
          branch: r.branchId ? entityRef<Branch>(r.branchId) : null,
          service: entityRef<SalonService>(r.serviceId),
          dueDate: r.dueDate,
          reason: `Chu kỳ quay lại dịch vụ "${r.serviceName}"`,
          status: RecallTaskStatus.PENDING,
        }));
        created++;
      }

      await this.audit.log(user, 'RECALL_GENERATE', 'RecallTask', null, `Tạo ${created} tác vụ chăm sóc khách quay lại`, null, { branchId, horizon }, m);
      return { created, horizon };
    });
  }

  async updateRecall(id: number, dto: { status: RecallTaskStatus; note?: string }, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const task = await m.findOneBy(RecallTask, { id });
      if (!task) throw new NotFoundException('Không tìm thấy tác vụ chăm sóc');
      if (task.branch) assertBranch(user, task.branch.id);
      task.status = dto.status;
      if (dto.note !== undefined) task.note = dto.note?.trim() || null;
      task.handledBy = user.employeeId ? entityRef<Employee>(user.employeeId) : null;
      task.handledAt = new Date();
      await m.save(task);
      await this.audit.log(user, 'RECALL_UPDATE', 'RecallTask', id, `Cập nhật recall #${id} → ${dto.status}`, null, dto, m);
      return task;
    });
  }

  // ---------------------------------------------------------------- Danh sách chờ thông minh (Waitlist)

  async listWaitlist(branchId?: number | null, date?: string, status?: WaitlistStatus) {
    return this.ds.getRepository(WaitlistEntry).find({
      where: {
        ...(branchId ? { branch: { id: branchId } } : {}),
        ...(date ? { desiredDate: date } : {}),
        ...(status ? { status } : {}),
      },
      order: { desiredDate: 'ASC', createdAt: 'ASC' },
      take: 100,
    });
  }

  async addWaitlist(
    dto: { branchId?: number; name: string; phone: string; desiredDate: string; preferredTime?: string; serviceIds: number[]; stylistId?: number | null; note?: string },
    user: AuthUser | null,
  ) {
    return this.ds.transaction(async (m) => {
      const branch = await this.branches.resolve(dto.branchId, user?.employeeId ?? null, m);
      const customer = user?.customerId
        ? await m.findOneBy(Customer, { id: user.customerId })
        : await m.findOneBy(Customer, { phone: dto.phone.trim() });
      const entry = m.create(WaitlistEntry, {
        branch: entityRef<Branch>(branch.id),
        customer: customer ? entityRef<Customer>(customer.id) : null,
        name: dto.name.trim(),
        phone: dto.phone.trim(),
        desiredDate: dto.desiredDate,
        preferredTime: dto.preferredTime?.trim() || null,
        serviceIds: [...new Set(dto.serviceIds)],
        stylistId: dto.stylistId ?? null,
        status: WaitlistStatus.WAITING,
        note: dto.note?.trim() || null,
      });
      const saved = await m.save(entry);
      if (user) await this.audit.log(user, 'WAITLIST_ADD', 'WaitlistEntry', saved.id, `Thêm waitlist ${saved.name} (${saved.desiredDate}) tại ${branch.name}`, null, dto, m);
      return m.findOneByOrFail(WaitlistEntry, { id: saved.id });
    });
  }

  async cancelWaitlist(id: number, user: AuthUser) {
    const repo = this.ds.getRepository(WaitlistEntry);
    const entry = await repo.findOneBy({ id });
    if (!entry) throw new NotFoundException('Không tìm thấy mục danh sách chờ');
    assertBranch(user, entry.branch.id);
    if (entry.status === WaitlistStatus.CONVERTED) throw new BusinessRuleError('WAITLIST', 'Mục này đã chuyển thành lịch hẹn');
    entry.status = WaitlistStatus.CANCELLED;
    await repo.save(entry);
    return entry;
  }

  async notifyWaitlist(id: number, user: AuthUser) {
    const repo = this.ds.getRepository(WaitlistEntry);
    const entry = await repo.findOneBy({ id });
    if (!entry) throw new NotFoundException('Không tìm thấy mục danh sách chờ');
    assertBranch(user, entry.branch.id);
    entry.status = WaitlistStatus.NOTIFIED;
    entry.notifiedAt = new Date();
    await repo.save(entry);
    void this.deskEvents.publish('desk.waitlist', null, entry);
    return entry;
  }

  /** Được gọi tự động khi một lịch hẹn bị hủy để đề xuất khách waitlist đầu tiên phù hợp. */
  async matchAfterCancellation(m: EntityManager, branchId: number, desiredDate: string, serviceIds: number[], stylistId?: number | null) {
    const waiting = await m.find(WaitlistEntry, {
      where: { branch: { id: branchId }, desiredDate, status: WaitlistStatus.WAITING },
      order: { createdAt: 'ASC' },
    });
    const bestId = pickBestWaitlistMatch(waiting, serviceIds, stylistId);
    if (!bestId) return null;
    const match = waiting.find((w) => w.id === bestId)!;
    match.status = WaitlistStatus.NOTIFIED;
    match.notifiedAt = new Date();
    await m.save(match);
    void this.deskEvents.publish('desk.waitlist', null, match);
    return match;
  }
}
