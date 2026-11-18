import { Check, Column, Entity, Index, JoinColumn, ManyToOne, OneToOne, PrimaryColumn } from 'typeorm';
import { BaseEntity } from '../common/base.entity';
import { Branch } from '../branches/branch.entity';
import { Employee, WorkShift } from '../employees/employee.entities';

@Entity('attendance_pins')
export class AttendancePin {
  @PrimaryColumn() employeeId: number;
  @OneToOne(() => Employee, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'employeeId' }) employee: Employee;
  @Column({ select: false }) pinHash: string;
}

@Entity('attendance_policy')
export class AttendancePolicy {
  @PrimaryColumn() id: number;
  @Column({ type: 'date' }) effectiveDate: string;
}

@Entity('attendance_records')
@Index('IDX_attendance_employee_date', ['employeeId', 'workDate'])
@Check('"checkedOutAt" IS NULL OR "checkedOutAt" >= "checkedInAt"')
export class AttendanceRecord extends BaseEntity {
  @Column({ unique: true }) workShiftId: number;
  @OneToOne(() => WorkShift) @JoinColumn({ name: 'workShiftId' }) workShift: WorkShift;
  @Column() employeeId: number;
  @ManyToOne(() => Employee, { nullable: false }) @JoinColumn({ name: 'employeeId' }) employee: Employee;
  @Column() branchId: number;
  @ManyToOne(() => Branch, { nullable: false }) @JoinColumn({ name: 'branchId' }) branch: Branch;
  @Column({ type: 'date' }) workDate: string;
  @Column({ type: 'jsonb' }) ranges: { start: number; end: number }[];
  @Column({ type: 'timestamptz' }) checkedInAt: Date;
  @Column({ type: 'timestamptz', nullable: true }) checkedOutAt: Date | null;
}
