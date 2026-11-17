import { Column, Entity } from 'typeorm';
import { BaseEntity } from '../common/base.entity';

/** Trạng thái chi nhánh. Chi nhánh INACTIVE không nhận lịch, không tính vào báo cáo mặc định. */
export enum BranchStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}

/**
 * Chi nhánh salon (SL-02). Hồ sơ khách và danh mục dịch vụ dùng chung toàn hệ thống,
 * mọi dữ liệu vận hành (nhân viên, ca, thiết bị, lịch hẹn, phiên, hóa đơn, chi phí, tồn kho)
 * đều thuộc đúng một chi nhánh.
 */
@Entity('branches')
export class Branch extends BaseEntity {
  @Column({ unique: true, length: 20 })
  code: string;

  @Column({ length: 120 })
  name: string;

  @Column({ length: 200 })
  address: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  phone: string | null;

  /** Giờ mở/đóng cửa riêng của chi nhánh, dùng khi tính khung giờ trống (BR-03). */
  @Column({ length: 5, default: '08:00' })
  openTime: string;

  @Column({ length: 5, default: '20:00' })
  closeTime: string;

  @Column({ type: 'enum', enum: BranchStatus, default: BranchStatus.ACTIVE })
  status: BranchStatus;

  isOpen(): boolean {
    return this.status === BranchStatus.ACTIVE;
  }
}
