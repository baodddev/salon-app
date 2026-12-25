import { Check, Column, Entity, ManyToOne, Unique } from 'typeorm';
import { BaseEntity } from '../common/base.entity';
import { Branch } from '../branches/branch.entity';
import { Employee } from './employee.entities';

/**
 * Lịch luân chuyển nhân viên liên chi nhánh theo thứ trong tuần (0 = Chủ nhật .. 6 = Thứ bảy).
 * Ví dụ: Thợ giỏi làm T2–T4 ở CN1 (chi nhánh gốc), T5–CN luân chuyển sang CN2.
 */
@Entity('employee_branch_rotations')
@Unique(['employee', 'weekday'])
@Check('CHK_rotation_weekday', `weekday >= 0 AND weekday <= 6`)
export class EmployeeBranchRotation extends BaseEntity {
  @ManyToOne(() => Employee, { onDelete: 'CASCADE', eager: true })
  employee: Employee;

  /** 0 = CN, 1 = T2, ..., 6 = T7 */
  @Column({ type: 'int' })
  weekday: number;

  @ManyToOne(() => Branch, { onDelete: 'CASCADE', eager: true })
  branch: Branch;
}

/** Xác định chi nhánh hiệu lực của một nhân viên trong một ngày (thứ trong tuần). */
export function resolveEffectiveBranchId(
  homeBranchId: number,
  weekday: number,
  rotations: { weekday: number; branchId: number }[],
): number {
  const match = rotations.find((r) => r.weekday === weekday);
  return match ? match.branchId : homeBranchId;
}
