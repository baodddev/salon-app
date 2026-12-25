import { Check, Column, Entity, ManyToOne } from 'typeorm';
import { BaseEntity, moneyColumn } from '../common/base.entity';
import { Customer } from '../customers/customer.entity';
import { SalonService } from '../catalog/service.entity';

/** Gói dịch vụ bán trả trước, vd "Combo 10 lần gội". */
@Entity('service_packages')
@Check('CHK_service_packages_valid', `sessions > 0 AND price >= 0 AND "validDays" > 0`)
export class ServicePackage extends BaseEntity {
  @Column({ length: 120 })
  name: string;

  @ManyToOne(() => SalonService, { eager: true })
  service: SalonService;

  /** Số lần dùng của gói. */
  @Column()
  sessions: number;

  @Column(moneyColumn)
  price: number;

  /** Số ngày dùng được kể từ lúc thanh toán. */
  @Column()
  validDays: number;

  @Column({ default: true })
  active: boolean;
}

/** Gói khách đã mua (sinh khi hóa đơn bán gói thanh toán đủ). Mỗi lần dùng trừ `remaining`. */
@Entity('customer_packages')
@Check('CHK_customer_packages_bounds', `total > 0 AND remaining >= 0 AND remaining <= total`)
export class CustomerPackage extends BaseEntity {
  @ManyToOne(() => Customer, { eager: true })
  customer: Customer;

  @Column({ length: 120 })
  name: string;

  @ManyToOne(() => SalonService, { eager: true })
  service: SalonService;

  @Column()
  total: number;

  @Column()
  remaining: number;

  /** Ngày cuối còn dùng được. */
  @Column({ type: 'date' })
  expiresOn: string;

  /** Hóa đơn bán gói; hủy hóa đơn thì vô hiệu gói (chỉ khi chưa dùng lần nào). */
  @Column()
  saleInvoiceId: number;

  @Column({ default: true })
  active: boolean;
}

/** Voucher quà tặng: mã, mệnh giá, hạn dùng; dùng một lần khi thanh toán. */
@Entity('vouchers')
@Check('CHK_vouchers_pos', `value > 0`)
export class Voucher extends BaseEntity {
  @Column({ unique: true, length: 20 })
  code: string;

  @Column(moneyColumn)
  value: number;

  /** Ngày cuối còn dùng được. */
  @Column({ type: 'date' })
  expiresOn: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  note: string | null;

  @Column({ default: true })
  active: boolean;

  /** Hóa đơn đang giữ voucher; null = chưa dùng. Hủy hóa đơn hoặc bỏ dòng voucher thì trả về null. */
  @Column({ type: 'int', nullable: true })
  invoiceId: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  usedAt: Date | null;
}
