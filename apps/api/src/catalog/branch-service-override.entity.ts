import { Check, Column, Entity, ManyToOne, Unique } from 'typeorm';
import { BaseEntity } from '../common/base.entity';
import { Branch } from '../branches/branch.entity';
import { SalonService } from './service.entity';

/**
 * Ghi đè bảng giá / trạng thái mở bán dịch vụ theo từng chi nhánh.
 * Ví dụ: chi nhánh Quận 1 bán giá cao hơn chi nhánh ngoại thành, hoặc tạm ngưng dịch vụ riêng một chi nhánh.
 */
@Entity('branch_service_overrides')
@Unique(['branch', 'service'])
@Check('CHK_branch_service_price_nonneg', `price IS NULL OR price >= 0`)
export class BranchServiceOverride extends BaseEntity {
  @ManyToOne(() => Branch, { onDelete: 'CASCADE', eager: true })
  branch: Branch;

  @ManyToOne(() => SalonService, { onDelete: 'CASCADE', eager: true })
  service: SalonService;

  /** null = dùng giá gốc `SalonService.basePrice`. */
  @Column({ type: 'bigint', nullable: true, transformer: { to: (v: number | null) => v, from: (v: string | null) => (v == null ? null : Number(v)) } })
  price: number | null;

  /** false = tạm ngưng bán dịch vụ này riêng ở chi nhánh này. */
  @Column({ default: true })
  active: boolean;
}

export function effectiveServicePrice(basePrice: number, override?: Pick<BranchServiceOverride, 'price'> | null): number {
  return override?.price != null ? override.price : basePrice;
}
