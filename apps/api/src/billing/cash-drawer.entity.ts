import { Check, Column, Entity, Index, ManyToOne } from 'typeorm';
import { BaseEntity, moneyColumn } from '../common/base.entity';
import { Branch } from '../branches/branch.entity';
import { Employee } from '../employees/employee.entities';

export enum CashDrawerStatus {
  OPEN = 'OPEN',
  CLOSED = 'CLOSED',
}

/**
 * Ca chốt két tiền mặt đầu ca – cuối ca tại từng chi nhánh.
 * Giúp phát hiện chênh lệch tiền mặt (thừa/thiếu) khi giao ca lễ tân.
 */
@Entity('cash_drawer_shifts')
@Index('IDX_cash_drawer_branch_opened', ['branch', 'openedAt'])
@Check('CHK_cash_drawer_float_nonneg', `"openingFloat" >= 0`)
export class CashDrawerShift extends BaseEntity {
  @ManyToOne(() => Branch, { eager: true })
  branch: Branch;

  @ManyToOne(() => Employee, { nullable: true, eager: true })
  openedBy: Employee | null;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  openedAt: Date;

  /** Tiền mặt đầu ca (tiền lẻ chuẩn bị sẵn). */
  @Column(moneyColumn)
  openingFloat: number;

  @Column({ type: 'enum', enum: CashDrawerStatus, default: CashDrawerStatus.OPEN })
  status: CashDrawerStatus;

  @ManyToOne(() => Employee, { nullable: true, eager: true })
  closedBy: Employee | null;

  @Column({ type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  /** Tiền mặt kỳ vọng = openingFloat + CASH thu - REFUND tiền mặt (tính tự động lúc đóng ca). */
  @Column({ type: 'bigint', nullable: true, transformer: { to: (v: number | null) => v, from: (v: string | null) => (v == null ? null : Number(v)) } })
  expectedCash: number | null;

  /** Tiền mặt thực tế kiểm đếm lúc đóng ca. */
  @Column({ type: 'bigint', nullable: true, transformer: { to: (v: number | null) => v, from: (v: string | null) => (v == null ? null : Number(v)) } })
  actualCash: number | null;

  /** Chênh lệch = actualCash - expectedCash (âm = thiếu, dương = thừa). */
  @Column({ type: 'bigint', nullable: true, transformer: { to: (v: number | null) => v, from: (v: string | null) => (v == null ? null : Number(v)) } })
  discrepancy: number | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @ManyToOne(() => Employee, { nullable: true, eager: true })
  reviewedBy: Employee | null;

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  reviewNote: string | null;
}
