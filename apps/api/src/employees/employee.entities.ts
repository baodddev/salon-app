import { Check, Column, Entity, Index, JoinTable, ManyToMany, ManyToOne, OneToMany } from 'typeorm';
import { BaseEntity, moneyColumn } from '../common/base.entity';
import { EmployeePosition, EmployeeStatus, LeaveRequestStatus, ShiftStatus } from '../common/enums';
import { SalonService } from '../catalog/service.entity';
import { Branch } from '../branches/branch.entity';
import { minutesOf, vnDateString, vnTimeString } from '../common/time';

/** Nhân viên (mục 2.2): chủ, lễ tân, thợ chính, thợ phụ. */
@Entity('employees')
@Check('CHK_employees_valid', `"baseSalary" >= 0 AND ("commissionRate" IS NULL OR ("commissionRate" >= 0 AND "commissionRate" <= 1))`)
export class Employee extends BaseEntity {
  @Column({ unique: true, length: 20 })
  code: string;

  @Column({ length: 120 })
  fullName: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  phone: string | null;

  @Column({ type: 'enum', enum: EmployeePosition })
  position: EmployeePosition;

  /** Cấp bậc hiển thị: MASTER STYLIST, SENIOR STYLIST... */
  @Column({ type: 'varchar', length: 40, nullable: true })
  level: string | null;

  @Column({ type: 'text', nullable: true })
  bio: string | null;

  @Column({ type: 'enum', enum: EmployeeStatus, default: EmployeeStatus.ACTIVE })
  status: EmployeeStatus;

  /** Nhân viên làm việc tại một chi nhánh; khung giờ trống và lịch hẹn tính theo chi nhánh này. */
  @ManyToOne(() => Branch, { eager: true })
  branch: Branch;

  /**
   * Chính sách hoa hồng riêng (0..1 trên giá dịch vụ). null = theo cấu hình từng dịch vụ.
   * Khi có giá trị, mỗi dịch vụ nhân viên tham gia trả đúng tỷ lệ này thay cho phần chia của dịch vụ.
   */
  @Column({ type: 'numeric', precision: 5, scale: 4, nullable: true, transformer: { to: (v: number | null) => v, from: (v: string | null) => (v == null ? null : Number(v)) } })
  commissionRate: number | null;

  /** Lương cơ bản theo tháng (VND); 0 = chỉ ăn hoa hồng. */
  @Column(moneyColumn)
  baseSalary: number;

  /** Hiển thị trên website khách hàng. */
  @Column({ default: true })
  publicProfile: boolean;

  /** Các dịch vụ nhân viên có thể thực hiện (EmployeeService, BR-04). */
  @ManyToMany(() => SalonService, { eager: false })
  @JoinTable({ name: 'employee_services' })
  skills: SalonService[];

  @OneToMany(() => WorkShift, (s) => s.employee)
  shifts: WorkShift[];

  canPerform(serviceId: number): boolean {
    return (this.skills ?? []).some((s) => s.id === serviceId);
  }

  isWorking(): boolean {
    return this.status === EmployeeStatus.ACTIVE;
  }
}

/** Ca làm việc trong một ngày (BR-02). */
@Entity('work_shifts')
@Index('UQ_work_shifts_emp_date', ['employee', 'date'], { unique: true })
export class WorkShift extends BaseEntity {
  @ManyToOne(() => Employee, (e) => e.shifts, { onDelete: 'CASCADE', eager: true })
  employee: Employee;

  @Column({ type: 'date' })
  date: string;

  @Column({ length: 5 })
  startTime: string;

  @Column({ length: 5 })
  endTime: string;

  @ManyToOne(() => Branch, { eager: true })
  branch: Branch;

  @Column({ type: 'enum', enum: ShiftStatus, default: ShiftStatus.SCHEDULED })
  status: ShiftStatus;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  /** Nghỉ giữa ca [leaveStart, leaveEnd), null = làm đủ ca. */
  @Column({ type: 'varchar', length: 5, nullable: true })
  leaveStart: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  leaveEnd: string | null;

  @Column({ type: 'text', nullable: true })
  leaveReason: string | null;

  /** Các khoảng thực sự làm việc trong ca (phút trong ngày), đã trừ phần nghỉ giữa ca và kẹp trong [startTime, endTime]. */
  workRanges(): { start: number; end: number }[] {
    if (this.status !== ShiftStatus.SCHEDULED) return [];
    const start = minutesOf(this.startTime);
    const end = minutesOf(this.endTime);
    if (end <= start) return [];
    if (!this.leaveStart || !this.leaveEnd) return [{ start, end }];
    const ls = Math.max(start, Math.min(end, minutesOf(this.leaveStart)));
    const le = Math.max(start, Math.min(end, minutesOf(this.leaveEnd)));
    if (le <= ls) return [{ start, end }];
    return [{ start, end: ls }, { start: le, end }].filter((r) => r.end > r.start);
  }

  /** Ca có bao trọn khoảng [start, end) không (cùng ngày). */
  covers(start: Date, end: Date): boolean {
    if (vnDateString(start) !== this.date) return false;
    const s = minutesOf(vnTimeString(start));
    const e = vnDateString(end) === this.date ? minutesOf(vnTimeString(end)) : 24 * 60;
    return this.workRanges().some((r) => s >= r.start && e <= r.end);
  }
}

/** Yêu cầu nghỉ của thợ: chỉ áp dụng và xếp lại lịch khách sau khi chủ salon duyệt. */
@Entity('leave_requests')
@Index('UQ_leave_requests_pending', ['employee', 'date'], { unique: true, where: `"status" = 'PENDING'` })
export class LeaveRequest extends BaseEntity {
  @ManyToOne(() => Employee, { onDelete: 'CASCADE', eager: true })
  employee: Employee;

  @Column({ type: 'date' })
  date: string;

  @Column({ length: 5 })
  fromTime: string;

  @Column({ length: 5 })
  toTime: string;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({ type: 'enum', enum: LeaveRequestStatus, default: LeaveRequestStatus.PENDING })
  status: LeaveRequestStatus;

  @Column({ type: 'varchar', length: 120, nullable: true })
  handledBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  handledAt: Date | null;

  @Column({ type: 'text', nullable: true })
  handledNote: string | null;
}

/** Khoản cộng/trừ vào lương một tháng (thưởng, phụ cấp, phạt, tạm ứng). Âm = trừ. */
@Entity('payroll_adjustments')
export class PayrollAdjustment extends BaseEntity {
  @ManyToOne(() => Employee, { onDelete: 'CASCADE', eager: true })
  employee: Employee;

  /** Tháng tính lương "YYYY-MM". */
  @Index()
  @Column({ length: 7 })
  month: string;

  @Column(moneyColumn)
  amount: number;

  @Column({ length: 200 })
  description: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  createdBy: string | null;
}
