import { Column, Entity, Index, JoinColumn, OneToOne } from 'typeorm';
import { BaseEntity } from '../common/base.entity';
import { PasswordResetStatus, Role } from '../common/enums';
import { BusinessRuleError } from '../common/business.error';
import { Customer } from '../customers/customer.entity';
import { Employee } from '../employees/employee.entities';

/** Tài khoản đăng nhập. Gắn với Employee (nhân viên) hoặc Customer (thành viên). */
@Entity('user_accounts')
export class UserAccount extends BaseEntity {
  /** Mã nhân viên, email hoặc số điện thoại của khách. */
  @Column({ unique: true, length: 120 })
  username: string;

  /** bcrypt hash — không lưu mật khẩu dạng văn bản (NFR-07). */
  @Column({ select: false })
  passwordHash: string;

  @Column({ type: 'enum', enum: Role })
  role: Role;

  @Column({ default: true })
  active: boolean;

  /** Bắt buộc đổi mật khẩu ở lần đăng nhập tới (tài khoản mới tạo / vừa cấp lại). */
  @Column({ default: false })
  mustChangePassword: boolean;

  /** Tăng khi đổi/cấp lại mật khẩu hoặc khóa tài khoản để vô hiệu mọi JWT đã cấp. */
  @Column({ default: 0 })
  tokenVersion: number;

  @Column({ type: 'timestamptz', nullable: true })
  lastLoginAt: Date | null;

  /** Mã tài khoản Google (claim `sub`) đã liên kết, để đăng nhập bằng Google. */
  @Column({ type: 'varchar', length: 64, nullable: true, unique: true })
  googleSub: string | null;

  @OneToOne(() => Employee, { nullable: true, eager: true })
  @JoinColumn()
  employee: Employee | null;

  @OneToOne(() => Customer, { nullable: true, eager: true })
  @JoinColumn()
  customer: Customer | null;

  /** Bất biến XOR: tài khoản CUSTOMER phải gắn đúng Customer; tài khoản nhân viên phải gắn đúng Employee. */
  assertValidLink(): void {
    const hasCustomer = Boolean(this.customer);
    const hasEmployee = Boolean(this.employee);
    if (this.role === Role.CUSTOMER) {
      if (!hasCustomer || hasEmployee) {
        throw new BusinessRuleError('ACCOUNT_LINK', 'Tài khoản khách hàng phải gắn với đúng một hồ sơ khách hàng');
      }
      return;
    }
    if (!hasEmployee || hasCustomer) {
      throw new BusinessRuleError('ACCOUNT_LINK', 'Tài khoản nhân viên phải gắn với đúng một hồ sơ nhân viên');
    }
  }
}

/** Yêu cầu cấp lại mật khẩu của khách (không có SMS/OTP — lễ tân gọi xác minh rồi cấp mật khẩu tạm). */
@Entity('password_reset_requests')
@Index('UQ_password_reset_pending_phone', ['phone'], { unique: true, where: `"status" = 'PENDING'` })
export class PasswordResetRequest extends BaseEntity {
  @Column({ length: 20 })
  phone: string;

  @Column({ length: 120 })
  fullName: string;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  /** PENDING | DONE | REJECTED */
  @Column({ length: 10, default: PasswordResetStatus.PENDING })
  status: PasswordResetStatus;

  @Column({ type: 'varchar', length: 120, nullable: true })
  handledBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  handledAt: Date | null;
}
