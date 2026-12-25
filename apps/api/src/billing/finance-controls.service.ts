import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { CashDrawerShift, CashDrawerStatus } from './cash-drawer.entity';
import { DiscountApprovalRequest, DiscountApprovalStatus } from './discount-approval.entity';
import { Invoice } from './billing.entities';
import { Branch } from '../branches/branch.entity';
import { Employee } from '../employees/employee.entities';
import { BranchesService } from '../branches/branches.module';
import { AuthUser } from '../common/auth.decorators';
import { assertBranch } from '../common/branch-scope';
import { BusinessRuleError } from '../common/business.error';
import { AuditService } from '../common/shared.services';
import { entityRef } from '../common/value-objects';
import { InvoiceStatus } from '../common/enums';

@Injectable()
export class FinanceControlsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly branches: BranchesService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------- Chốt két tiền mặt đầu/cuối ca

  async listShifts(branchId?: number | null) {
    return this.ds.getRepository(CashDrawerShift).find({
      where: branchId ? { branch: { id: branchId } } : {},
      order: { openedAt: 'DESC' },
      take: 50,
    });
  }

  async openShift(dto: { branchId?: number; openingFloat: number; note?: string }, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const branch = await this.branches.resolve(dto.branchId, user.employeeId, m);
      assertBranch(user, branch.id);
      const existing = await m.findOne(CashDrawerShift, {
        where: { branch: { id: branch.id }, status: CashDrawerStatus.OPEN },
      });
      if (existing) {
        throw new BusinessRuleError('CASH_DRAWER', `Chi nhánh ${branch.name} đang có ca két #${existing.id} chưa đóng`);
      }
      const shift = m.create(CashDrawerShift, {
        branch: entityRef<Branch>(branch.id),
        openedBy: user.employeeId ? entityRef<Employee>(user.employeeId) : null,
        openedAt: new Date(),
        openingFloat: dto.openingFloat,
        status: CashDrawerStatus.OPEN,
        note: dto.note?.trim() || null,
      });
      const saved = await m.save(shift);
      await this.audit.log(user, 'CASH_SHIFT_OPEN', 'CashDrawerShift', saved.id, `Mở ca két ${branch.name}: đầu ca ${dto.openingFloat}`, null, dto, m);
      return m.findOneByOrFail(CashDrawerShift, { id: saved.id });
    });
  }

  async closeShift(id: number, dto: { actualCash: number; note?: string }, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      await m.query('SELECT id FROM cash_drawer_shifts WHERE id = $1 FOR UPDATE', [id]);
      const shift = await m.findOneBy(CashDrawerShift, { id });
      if (!shift) throw new NotFoundException('Không tìm thấy ca két');
      assertBranch(user, shift.branch.id);
      if (shift.status !== CashDrawerStatus.OPEN) {
        throw new BusinessRuleError('CASH_DRAWER', 'Ca két này đã đóng');
      }
      const closedAt = new Date();
      const [cashRow]: { net: string }[] = await m.query(
        `SELECT COALESCE(SUM(p.amount), 0) AS net
           FROM payments p
           JOIN invoices i ON i.id = p."invoiceId"
          WHERE i."branchId" = $1
            AND p.status = 'SUCCEEDED'
            AND p.method IN ('CASH', 'REFUND')
            AND COALESCE(p."confirmedAt", p."createdAt") >= $2
            AND COALESCE(p."confirmedAt", p."createdAt") <= $3`,
        [shift.branch.id, shift.openedAt, closedAt],
      );
      const expectedCash = shift.openingFloat + Number(cashRow?.net ?? 0);
      const discrepancy = dto.actualCash - expectedCash;
      shift.status = CashDrawerStatus.CLOSED;
      shift.closedBy = user.employeeId ? entityRef<Employee>(user.employeeId) : null;
      shift.closedAt = closedAt;
      shift.expectedCash = expectedCash;
      shift.actualCash = dto.actualCash;
      shift.discrepancy = discrepancy;
      if (dto.note?.trim()) shift.note = [shift.note, dto.note.trim()].filter(Boolean).join(' | ');
      await m.save(shift);
      await this.audit.log(
        user, 'CASH_SHIFT_CLOSE', 'CashDrawerShift', shift.id,
        `Đóng ca két #${shift.id}: kỳ vọng ${expectedCash}, thực đếm ${dto.actualCash}, lệch ${discrepancy}`,
        null, { expectedCash, actualCash: dto.actualCash, discrepancy }, m,
      );
      return m.findOneByOrFail(CashDrawerShift, { id: shift.id });
    });
  }

  async reviewShift(id: number, note: string | undefined, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const shift = await m.findOneBy(CashDrawerShift, { id });
      if (!shift) throw new NotFoundException('Không tìm thấy ca két');
      assertBranch(user, shift.branch.id);
      if (shift.status !== CashDrawerStatus.CLOSED) {
        throw new BusinessRuleError('CASH_DRAWER', 'Chỉ xác nhận đối soát cho ca đã đóng');
      }
      shift.reviewedBy = user.employeeId ? entityRef<Employee>(user.employeeId) : null;
      shift.reviewedAt = new Date();
      shift.reviewNote = note?.trim() || null;
      await m.save(shift);
      await this.audit.log(user, 'CASH_SHIFT_REVIEW', 'CashDrawerShift', shift.id, `Duyệt đối soát ca két #${shift.id}`, null, { note }, m);
      return m.findOneByOrFail(CashDrawerShift, { id: shift.id });
    });
  }

  // ---------------------------------------------------------------- Duyệt giảm giá vượt ngưỡng (maker-checker)

  async listDiscountApprovals(branchId?: number | null, status?: DiscountApprovalStatus) {
    return this.ds.getRepository(DiscountApprovalRequest).find({
      where: {
        ...(branchId ? { branch: { id: branchId } } : {}),
        ...(status ? { status } : {}),
      },
      order: { createdAt: 'DESC' },
      take: 100,
    });
  }

  async decideDiscountApproval(id: number, approve: boolean, note: string | undefined, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const req = await m.findOneBy(DiscountApprovalRequest, { id });
      if (!req) throw new NotFoundException('Không tìm thấy yêu cầu duyệt giảm giá');
      assertBranch(user, req.branch.id);
      if (req.status !== DiscountApprovalStatus.PENDING) {
        throw new BusinessRuleError('APPROVAL', 'Yêu cầu duyệt giảm giá đã được xử lý');
      }
      req.status = approve ? DiscountApprovalStatus.APPROVED : DiscountApprovalStatus.REJECTED;
      req.decidedBy = user.employeeId ? entityRef<Employee>(user.employeeId) : null;
      req.decidedAt = new Date();
      req.decisionNote = note?.trim() || null;
      await m.save(req);

      let invoice: Invoice | null = null;
      if (approve) {
        await m.query('SELECT id FROM invoices WHERE id = $1 FOR UPDATE', [req.invoice.id]);
        invoice = await m.findOneByOrFail(Invoice, { id: req.invoice.id });
        if (!invoice.isEditable()) {
          throw new BusinessRuleError('BR-10', 'Hóa đơn đã chốt hoặc đã hủy — không thể áp dụng giảm giá đã duyệt');
        }
        invoice.addAdjustment(req.description, -req.amount);
        await m.save(invoice);
        if (invoice.status === InvoiceStatus.PENDING && invoice.paidAmount() >= invoice.total) {
          invoice.status = InvoiceStatus.PAID;
          invoice.paidAt = new Date();
          await m.update(Invoice, invoice.id, { status: InvoiceStatus.PAID, paidAt: invoice.paidAt });
        }
      }
      await this.audit.log(
        user, approve ? 'DISCOUNT_APPROVE' : 'DISCOUNT_REJECT', 'DiscountApprovalRequest', id,
        `${approve ? 'Duyệt' : 'Từ chối'} giảm ${req.amount} trên ${req.invoice.code}: ${req.description}`,
        null, { note }, m,
      );
      return { request: req, invoice };
    });
  }

  async pendingCount(branchId?: number | null) {
    return this.ds.getRepository(DiscountApprovalRequest).count({
      where: {
        status: DiscountApprovalStatus.PENDING,
        ...(branchId ? { branch: { id: branchId } } : {}),
      },
    });
  }
}
