import { Check, Column, Entity, ManyToOne, OneToMany } from 'typeorm';
import { BaseEntity, moneyColumn } from '../common/base.entity';
import { BusinessRuleError } from '../common/business.error';
import { ComplaintStatus, ConsultationResult, EquipmentStatus } from '../common/enums';
import { Branch } from '../branches/branch.entity';
import { Customer } from '../customers/customer.entity';
import { Employee } from '../employees/employee.entities';
import { Invoice } from '../billing/billing.entities';
import { UserAccount } from '../auth/user-account.entity';

/** Vòng đời khiếu nại (BR-13: đã đóng là trạng thái kết thúc). */
export const COMPLAINT_TRANSITIONS: Record<ComplaintStatus, ComplaintStatus[]> = {
  [ComplaintStatus.RECEIVED]: [ComplaintStatus.IN_PROGRESS, ComplaintStatus.RESOLVED],
  [ComplaintStatus.IN_PROGRESS]: [ComplaintStatus.WAITING_CUSTOMER, ComplaintStatus.RESOLVED],
  [ComplaintStatus.WAITING_CUSTOMER]: [ComplaintStatus.IN_PROGRESS, ComplaintStatus.RESOLVED],
  [ComplaintStatus.RESOLVED]: [ComplaintStatus.CLOSED, ComplaintStatus.IN_PROGRESS],
  [ComplaintStatus.CLOSED]: [],
};

/** Khiếu nại / phản hồi (mục 3.10, BR-13: không xóa lịch sử). */
@Entity('complaints')
export class Complaint extends BaseEntity {
  @Column({ unique: true, length: 20 })
  code: string;

  /** Chi nhánh xử lý khiếu nại (SL-08). */
  @ManyToOne(() => Branch, { nullable: true, eager: true })
  branch: Branch | null;

  @ManyToOne(() => Customer, { nullable: true, eager: true })
  customer: Customer | null;

  @ManyToOne(() => Invoice, { nullable: true, eager: false })
  invoice: Invoice | null;

  @Column({ length: 200 })
  subject: string;

  @Column({ type: 'text' })
  content: string;

  @Column({ type: 'enum', enum: ComplaintStatus, default: ComplaintStatus.RECEIVED })
  status: ComplaintStatus;

  @ManyToOne(() => Employee, { nullable: true, eager: true })
  receivedBy: Employee | null;

  @ManyToOne(() => Employee, { nullable: true, eager: true })
  assignee: Employee | null;

  @Column({ type: 'text', nullable: true })
  resolution: string | null;

  @OneToMany(() => ComplaintHistory, (h) => h.complaint, { cascade: true, eager: false })
  history: ComplaintHistory[];

  canTransitionTo(next: ComplaintStatus): boolean {
    return COMPLAINT_TRANSITIONS[this.status].includes(next);
  }

  transitionTo(next: ComplaintStatus, resolution?: string | null): void {
    if (this.status === ComplaintStatus.CLOSED) {
      throw new BusinessRuleError('BR-13', 'Khiếu nại đã đóng, không thể chỉnh sửa thêm');
    }
    if (next !== this.status) {
      if (!this.canTransitionTo(next)) {
        throw new BusinessRuleError('BR-13', `Không thể chuyển ${this.status} → ${next}`);
      }
      if (next === ComplaintStatus.RESOLVED && !(resolution ?? this.resolution)) {
        throw new BusinessRuleError('BR-13', 'Cần ghi kết quả giải quyết');
      }
      if (this.status === ComplaintStatus.RESOLVED && next === ComplaintStatus.IN_PROGRESS && !resolution) {
        this.resolution = null;
      }
      this.status = next;
    }
    if (resolution !== undefined) this.resolution = resolution;
  }
}

@Entity('complaint_history')
export class ComplaintHistory extends BaseEntity {
  @ManyToOne(() => Complaint, (c) => c.history, { onDelete: 'CASCADE' })
  complaint: Complaint;

  @Column({ type: 'enum', enum: ComplaintStatus })
  status: ComplaintStatus;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ length: 120 })
  actorName: string;
}

/** Thiết bị (mục 3.11, BR-14). */
@Entity('equipment')
export class Equipment extends BaseEntity {
  @Column({ unique: true, length: 20 })
  code: string;

  @Column({ length: 120 })
  name: string;

  /** Thiết bị thuộc chi nhánh nào: BR-14 chỉ đếm máy dùng được của chi nhánh đó. */
  @ManyToOne(() => Branch, { eager: true })
  branch: Branch;

  /** Loại tài nguyên (EQUIPMENT_KINDS): ghế, giường gội, máy hấp... — dịch vụ tham chiếu loại này (BR-14). */
  @Column({ length: 20, default: 'KHAC' })
  kind: string;

  @Column({ type: 'varchar', length: 60, nullable: true })
  location: string | null;

  @Column({ type: 'date', nullable: true })
  purchaseDate: string | null;

  @Column(moneyColumn)
  cost: number;

  @Column({ type: 'enum', enum: EquipmentStatus, default: EquipmentStatus.IN_USE })
  status: EquipmentStatus;

  @OneToMany(() => MaintenanceRecord, (m) => m.equipment, { eager: false })
  maintenance: MaintenanceRecord[];

  isAvailable(): boolean {
    return this.status === EquipmentStatus.IN_USE;
  }

  /** Chuyển trạng thái thiết bị (thiết bị đã thanh lý không được đưa lại vào sử dụng). */
  transitionTo(next: EquipmentStatus): void {
    if (this.status === EquipmentStatus.RETIRED && next === EquipmentStatus.IN_USE) {
      throw new BusinessRuleError('EQUIPMENT', 'Thiết bị đã thanh lý không thể đưa lại vào sử dụng');
    }
    this.status = next;
  }
}

@Entity('maintenance_records')
@Check('CHK_maintenance_nonneg', `cost >= 0`)
export class MaintenanceRecord extends BaseEntity {
  @ManyToOne(() => Equipment, (e) => e.maintenance, { onDelete: 'CASCADE' })
  equipment: Equipment;

  @Column({ type: 'date' })
  date: string;

  @Column({ type: 'text' })
  description: string;

  @Column(moneyColumn)
  cost: number;
}

/** Chi phí vận hành (mục 3.11, BR-16). */
@Entity('expenses')
@Check('CHK_expenses_nonneg', `amount >= 0`)
export class ExpenseRecord extends BaseEntity {
  @Column({ type: 'date' })
  date: string;

  /** ĐIỆN NƯỚC, VẬT TƯ, SỬA CHỮA, MẶT BẰNG, KHÁC */
  @Column({ length: 40 })
  category: string;

  @Column(moneyColumn)
  amount: number;

  @Column({ type: 'text' })
  content: string;

  /** Chi phí hạch toán cho chi nhánh nào. */
  @ManyToOne(() => Branch, { eager: true })
  branch: Branch;

  @ManyToOne(() => Employee, { nullable: true, eager: true })
  recordedBy: Employee | null;
}

/** Phiên tư vấn trước khi chốt dịch vụ (mục 3.1.1). */
@Entity('consultations')
@Check('CHK_consultations_budget', `budget IS NULL OR budget >= 0`)
export class Consultation extends BaseEntity {
  /** Chi nhánh của phiên tư vấn (SL-08). */
  @ManyToOne(() => Branch, { nullable: true, eager: true })
  branch: Branch | null;

  @ManyToOne(() => Customer, { nullable: true, eager: true })
  customer: Customer | null;

  @ManyToOne(() => Employee, { eager: true })
  consultant: Employee;

  @Column({ type: 'text' })
  needs: string;

  @Column({ type: 'text', nullable: true })
  hairCondition: string | null;

  @Column({ type: 'bigint', nullable: true, transformer: { to: (v: number | null) => v, from: (v: string | null) => (v == null ? null : Number(v)) } })
  budget: number | null;

  @Column({ type: 'text' })
  proposal: string;

  @Column({ type: 'enum', enum: ConsultationResult })
  result: ConsultationResult;
}

/** Nhật ký thao tác quan trọng (NFR-08). */
@Entity('audit_logs')
export class AuditLog extends BaseEntity {
  @ManyToOne(() => UserAccount, { nullable: true, eager: false })
  actor: UserAccount | null;

  @Column({ length: 120 })
  actorName: string;

  @Column({ length: 60 })
  action: string;

  @Column({ length: 60 })
  entity: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  entityId: string | null;

  @Column({ type: 'text' })
  summary: string;

  @Column({ type: 'jsonb', nullable: true })
  before: unknown;

  @Column({ type: 'jsonb', nullable: true })
  after: unknown;
}

/** Bộ đếm sinh mã nghiệp vụ (KH-00001, LH-00001...). */
@Entity('code_sequences')
export class CodeSequence {
  @Column({ primary: true, length: 10 })
  prefix: string;

  @Column({ default: 0 })
  value: number;
}
