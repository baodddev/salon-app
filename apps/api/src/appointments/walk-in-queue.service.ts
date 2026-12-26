import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { BranchesService } from '../branches/branches.module';
import { SalonService } from '../catalog/service.entity';
import { AuthUser } from '../common/auth.decorators';
import { assertBranch } from '../common/branch-scope';
import { QueueStatus } from '../common/enums';
import { AuditService } from '../common/shared.services';
import { WalkInQueueEntry } from './appointment.entities';
import { AppointmentsService } from './appointments.service';

export interface WalkInQueueInput {
  name: string;
  phone?: string;
  serviceIds: number[];
  stylistId?: number | null;
  branchId?: number | null;
  note?: string;
}

/**
 * Tách khỏi `AppointmentsService` (SRP): quản lý toàn bộ hàng chờ walk-in (§7.3).
 */
@Injectable()
export class WalkInQueueService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly branches: BranchesService,
    private readonly audit: AuditService,
    private readonly appointments: AppointmentsService,
  ) {}

  list(branchId?: number | null) {
    return this.ds.manager.find(WalkInQueueEntry, {
      where: { status: QueueStatus.WAITING, ...(branchId ? { branch: { id: branchId } } : {}) },
      order: { createdAt: 'ASC' },
    });
  }

  async add(dto: WalkInQueueInput, user: AuthUser) {
    const branch = await this.branches.resolve(dto.branchId, user.employeeId);
    const list = await this.ds.manager.findBy(SalonService, { id: In(dto.serviceIds) });
    if (list.length !== new Set(dto.serviceIds).size) {
      throw new NotFoundException('Có dịch vụ không tồn tại');
    }
    const e = await this.ds.manager.save(
      WalkInQueueEntry,
      this.ds.manager.create(WalkInQueueEntry, {
        branch,
        name: dto.name.trim(),
        phone: dto.phone ?? null,
        serviceIds: dto.serviceIds,
        stylistId: dto.stylistId ?? null,
        note: dto.note ?? null,
      }),
    );
    await this.audit.log(user, 'QUEUE_ADD', 'WalkInQueueEntry', e.id, `Xếp hàng chờ (${branch.code}): ${e.name}`);
    return e;
  }

  /** Gọi khách vào: khóa/chiếm nguyên tử để tránh bấm 2 lần tạo 2 phiên; lỗi khả dụng thì trả lại WAITING. */
  async call(id: number, user: AuthUser) {
    // TypeORM + pg driver trả [rows, rowCount] cho câu UPDATE ... RETURNING.
    const [rows]: [
      {
        id: number;
        name: string;
        phone: string | null;
        serviceIds: string | number[];
        stylistId: number | null;
        branchId: number | null;
      }[],
      number,
    ] = await this.ds.query(
      `UPDATE walk_in_queue SET status = 'SERVED', "updatedAt" = now()
       WHERE id = $1 AND status = 'WAITING'
       RETURNING id, name, phone, "serviceIds", "stylistId", "branchId"`,
      [id],
    );
    const claimed = rows[0];
    if (!claimed) throw new NotFoundException('Khách không còn trong hàng chờ');
    try {
      assertBranch(user, claimed.branchId);
      const parsed: unknown =
        typeof claimed.serviceIds === 'string' ? JSON.parse(claimed.serviceIds) : claimed.serviceIds;
      const serviceIds: number[] = Array.isArray(parsed) ? parsed.map(Number) : [];
      const session = await this.appointments.walkIn(
        {
          serviceIds,
          stylistId: claimed.stylistId,
          branchId: claimed.branchId ?? user.branchId,
          customer: claimed.phone ? { fullName: claimed.name, phone: claimed.phone } : undefined,
          walkInName: claimed.name,
        },
        user,
      );
      await this.ds.manager.update(WalkInQueueEntry, claimed.id, { sessionId: session.id });
      return session;
    } catch (err) {
      await this.ds.manager.update(WalkInQueueEntry, claimed.id, { status: QueueStatus.WAITING });
      throw err;
    }
  }

  async cancel(id: number, user: AuthUser) {
    const e = await this.ds.manager.findOneBy(WalkInQueueEntry, { id });
    if (!e || e.status !== QueueStatus.WAITING) throw new NotFoundException('Khách không còn trong hàng chờ');
    assertBranch(user, e.branch?.id);
    // TypeORM + pg driver trả [rows, rowCount] cho câu UPDATE ... RETURNING.
    const [updatedRows]: [{ id: number }[], number] = await this.ds.query(
      `UPDATE walk_in_queue SET status = 'CANCELLED', "updatedAt" = now() WHERE id = $1 AND status = 'WAITING' RETURNING id`,
      [id],
    );
    if (!updatedRows.length) throw new NotFoundException('Khách không còn trong hàng chờ');
    await this.audit.log(user, 'QUEUE_CANCEL', 'WalkInQueueEntry', e.id, `Bỏ khỏi hàng chờ: ${e.name}`);
  }
}
