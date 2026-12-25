import { Check, Column, Entity, Index, ManyToOne, Unique } from 'typeorm';
import { BaseEntity, moneyColumn } from '../common/base.entity';
import { InventoryTxType, ProductKind } from '../common/enums';
import { Employee } from '../employees/employee.entities';
import { SalonService } from '../catalog/service.entity';
import { Branch } from '../branches/branch.entity';

/**
 * Sản phẩm bán lẻ hoặc nguyên vật liệu dùng trong dịch vụ (mục 3.7).
 * Tồn kho lưu theo cặp (sản phẩm, chi nhánh): mỗi chi nhánh một dòng cùng mã SKU (SL-07).
 */
@Entity('products')
@Unique(['branch', 'sku'])
@Check('CHK_products_nonneg', `price >= 0 AND "minStock" >= 0`)
export class Product extends BaseEntity {
  /** Chi nhánh giữ tồn kho của dòng này. */
  @ManyToOne(() => Branch, { eager: true })
  branch: Branch;

  @Column({ length: 30 })
  sku: string;

  @Column({ length: 160 })
  name: string;

  @Column({ type: 'enum', enum: ProductKind })
  kind: ProductKind;

  /** Đơn vị đóng gói: chai, tuýp, hộp... */
  @Column({ length: 20 })
  unit: string;

  /** Giá bán lẻ hiện tại (0 với nguyên vật liệu). */
  @Column(moneyColumn)
  price: number;

  /** Giá vốn bình quân gia quyền (VND/đơn vị) cập nhật mỗi lần nhập kho, dùng tính COGS thực tế. */
  @Column(moneyColumn)
  avgUnitCost: number;

  @Column({ default: 0 })
  stock: number;

  /** Mức tồn tối thiểu để cảnh báo (FR-19). */
  @Column({ default: 0 })
  minStock: number;

  @Column({ default: true })
  active: boolean;

  isLow(): boolean {
    return this.stock <= this.minStock;
  }
}

@Entity('suppliers')
export class Supplier extends BaseEntity {
  @Column({ length: 160 }) name: string;
  @Column({ length: 160, unique: true, select: false }) normalizedName: string;
  @Column({ default: true }) active: boolean;
}

/** Biến động kho. quantity có dấu: + nhập, - xuất. */
@Entity('inventory_transactions')
@Index('IDX_inventory_product_created', ['product', 'createdAt'])
@Index('IDX_inventory_tx_idempotency', ['idempotencyKey'], { where: `"idempotencyKey" IS NOT NULL` })
@Check('CHK_inv_tx_valid', `quantity <> 0 AND "unitCost" >= 0`)
export class InventoryTransaction extends BaseEntity {
  @ManyToOne(() => Product, { eager: true })
  product: Product;

  @ManyToOne(() => Supplier, { nullable: true, eager: true })
  supplier: Supplier | null;

  @Column({ type: 'enum', enum: InventoryTxType })
  type: InventoryTxType;

  @Column()
  quantity: number;

  @Column()
  stockAfter: number;

  @Column(moneyColumn)
  unitCost: number;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  reference: string | null;

  /** Khóa chống tạo trùng khi retry phiếu nhập/chuyển kho. */
  @Column({ type: 'varchar', length: 80, nullable: true })
  idempotencyKey: string | null;

  @ManyToOne(() => Employee, { nullable: true, eager: true })
  recordedBy: Employee | null;
}

/** Định mức nguyên vật liệu cho một lượt dịch vụ (FR-18): tự trừ kho khi phiên thanh toán xong. */
@Entity('service_materials')
@Unique(['service', 'product'])
@Check('CHK_service_materials_qty', `quantity > 0`)
export class ServiceMaterial extends BaseEntity {
  @ManyToOne(() => SalonService, { onDelete: 'CASCADE', eager: true })
  service: SalonService;

  @ManyToOne(() => Product, { eager: true })
  product: Product;

  /** Số đơn vị sản phẩm dùng cho mỗi lượt dịch vụ (mức chuẩn tóc trung bình/dày vừa). */
  @Column({ type: 'int' })
  quantity: number;

  /** true nếu vật tư là hóa chất tiêu hao tỷ lệ theo độ dài/dày tóc (thuốc nhuộm, oxy, tẩy...). */
  @Column({ default: false })
  scalesWithHair: boolean;
}
