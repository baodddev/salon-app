import { Check, Column, Entity, Index, ManyToOne } from 'typeorm';
import { BaseEntity, moneyColumn } from '../common/base.entity';
import { Branch } from '../branches/branch.entity';
import { Employee } from '../employees/employee.entities';
import { Invoice } from './billing.entities';

export enum DiscountApprovalStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

/**
 * Yêu cầu duyệt giảm giá thủ công vượt ngưỡng (maker-checker).
 * Ngăn chặn trước việc lễ tân tự ý giảm sâu trên hóa đơn mà không có quản lý/chủ phê duyệt.
 */
@Entity('discount_approval_requests')
@Index('IDX_discount_approval_status_branch', ['status', 'branch'])
@Check('CHK_discount_approval_amount_pos', `amount > 0`)
export class DiscountApprovalRequest extends BaseEntity {
  @ManyToOne(() => Invoice, { onDelete: 'CASCADE', eager: true })
  invoice: Invoice;

  @ManyToOne(() => Branch, { eager: true })
  branch: Branch;

  @ManyToOne(() => Employee, { nullable: true, eager: true })
  requestedBy: Employee | null;

  /** Số tiền giảm (dương, VND). */
  @Column(moneyColumn)
  amount: number;

  @Column({ length: 200 })
  description: string;

  @Column({ type: 'enum', enum: DiscountApprovalStatus, default: DiscountApprovalStatus.PENDING })
  status: DiscountApprovalStatus;

  @ManyToOne(() => Employee, { nullable: true, eager: true })
  decidedBy: Employee | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  decisionNote: string | null;
}
