import { Column, Entity, Index, ManyToOne } from 'typeorm';
import { BaseEntity } from '../common/base.entity';
import { Branch } from '../branches/branch.entity';
import { Customer } from '../customers/customer.entity';
import { Employee } from '../employees/employee.entities';
import { SalonService } from '../catalog/service.entity';

export enum RecallTaskStatus {
  PENDING = 'PENDING',
  CALLED = 'CALLED',
  BOOKED = 'BOOKED',
  DISMISSED = 'DISMISSED',
}

export enum WaitlistStatus {
  WAITING = 'WAITING',
  NOTIFIED = 'NOTIFIED',
  CONVERTED = 'CONVERTED',
  CANCELLED = 'CANCELLED',
}

/**
 * Tác vụ nhắc khách quay lại chủ động (vd: dặm chân nhuộm 6–8 tuần, phục hồi định kỳ).
 * Sinh tự động từ hóa đơn đã thanh toán có dịch vụ đặt `recallDays` hoặc hồ sơ công thức tóc có `nextTouchUpWeeks`.
 */
@Entity('recall_tasks')
@Index('IDX_recall_tasks_status_due', ['status', 'dueDate'])
export class RecallTask extends BaseEntity {
  @ManyToOne(() => Customer, { onDelete: 'CASCADE', eager: true })
  customer: Customer;

  @ManyToOne(() => Branch, { nullable: true, eager: true })
  branch: Branch | null;

  @ManyToOne(() => SalonService, { nullable: true, eager: true })
  service: SalonService | null;

  /** Ngày dự kiến nhắc khách (YYYY-MM-DD). */
  @Column({ type: 'date' })
  dueDate: string;

  @Column({ length: 240 })
  reason: string;

  @Column({ type: 'enum', enum: RecallTaskStatus, default: RecallTaskStatus.PENDING })
  status: RecallTaskStatus;

  @ManyToOne(() => Employee, { nullable: true, eager: true })
  handledBy: Employee | null;

  @Column({ type: 'timestamptz', nullable: true })
  handledAt: Date | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;
}

/**
 * Danh sách chờ thông minh (waitlist) khi khung giờ vàng cuối tuần kín lịch.
 * Khi có lịch bị hủy cùng chi nhánh & ngày, hệ thống tự khớp ưu tiên người xếp sớm nhất và báo quầy/thông báo.
 */
@Entity('waitlist_entries')
@Index('IDX_waitlist_branch_date_status', ['branch', 'desiredDate', 'status'])
export class WaitlistEntry extends BaseEntity {
  @ManyToOne(() => Branch, { eager: true })
  branch: Branch;

  @ManyToOne(() => Customer, { nullable: true, eager: true })
  customer: Customer | null;

  @Column({ length: 120 })
  name: string;

  @Column({ length: 20 })
  phone: string;

  /** Ngày mong muốn (YYYY-MM-DD). */
  @Column({ type: 'date' })
  desiredDate: string;

  /** Khung giờ ưu tiên ("HH:mm"), null = linh hoạt cả ngày. */
  @Column({ type: 'varchar', length: 5, nullable: true })
  preferredTime: string | null;

  @Column({ type: 'simple-json' })
  serviceIds: number[];

  @Column({ type: 'int', nullable: true })
  stylistId: number | null;

  @Column({ type: 'enum', enum: WaitlistStatus, default: WaitlistStatus.WAITING })
  status: WaitlistStatus;

  @Column({ type: 'timestamptz', nullable: true })
  notifiedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;
}
