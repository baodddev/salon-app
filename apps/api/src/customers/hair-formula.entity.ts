import { Check, Column, Entity, Index, ManyToOne } from 'typeorm';
import { BaseEntity } from '../common/base.entity';
import { HairLength, HairThickness } from '../common/enums';
import { Customer } from './customer.entity';
import { Employee } from '../employees/employee.entities';
import { Branch } from '../branches/branch.entity';
import { ServiceSession } from '../sessions/session.entities';

/**
 * Hồ sơ kỹ thuật / công thức màu & hóa chất có cấu trúc cho từng lần làm tóc.
 * Thay thế dần cho ghi chú text tự do `Customer.hairNotes` để stylist & AI Assistant tra cứu chính xác.
 */
@Entity('hair_formula_records')
@Index('IDX_hair_formula_customer_recorded', ['customer', 'recordedAt'])
@Check('CHK_hair_formula_bleach_nonneg', `"bleachCount" >= 0`)
export class HairFormulaRecord extends BaseEntity {
  @ManyToOne(() => Customer, { onDelete: 'CASCADE' })
  customer: Customer;

  @ManyToOne(() => ServiceSession, { nullable: true, onDelete: 'SET NULL' })
  session: ServiceSession | null;

  @ManyToOne(() => Employee, { nullable: true, eager: true })
  stylist: Employee | null;

  @ManyToOne(() => Branch, { nullable: true, eager: true })
  branch: Branch | null;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  recordedAt: Date;

  @Column({ type: 'enum', enum: HairLength, default: HairLength.MEDIUM })
  hairLength: HairLength;

  @Column({ type: 'enum', enum: HairThickness, default: HairThickness.NORMAL })
  hairThickness: HairThickness;

  /** Cấp độ nền tóc (vd: "3", "6N", "8.1"). */
  @Column({ type: 'varchar', length: 30, nullable: true })
  baseLevel: string | null;

  /** Số lần đã tẩy tóc trên nền hiện tại. */
  @Column({ type: 'int', default: 0 })
  bleachCount: number;

  /** Tên màu / kết quả mục tiêu (vd: "Nâu lạnh 6.1", "Balayage khói xám"). */
  @Column({ type: 'varchar', length: 120, nullable: true })
  targetShade: string | null;

  /** Công thức pha hóa chất chi tiết (vd: "60g 6.1 + 10g 0.88 + 70ml Oxy 6%"). */
  @Column({ type: 'text', nullable: true })
  formulaMix: string | null;

  /** Ghi chú dị ứng hóa chất / nhạy cảm da đầu. */
  @Column({ type: 'text', nullable: true })
  allergyNote: string | null;

  /** Kết quả test dị ứng da đầu (null = chưa test). */
  @Column({ type: 'boolean', nullable: true })
  patchTestPassed: boolean | null;

  /** Nhận xét tình trạng tóc sau khi làm. */
  @Column({ type: 'text', nullable: true })
  resultNote: string | null;

  /** Chu kỳ gợi ý dặm chân / chăm sóc lại (tuần, vd 6-8). */
  @Column({ type: 'int', nullable: true })
  nextTouchUpWeeks: number | null;
}
