import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { InjectDataSource, TypeOrmModule } from '@nestjs/typeorm';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayNotEmpty, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min, NotEquals, ValidateIf, ValidateNested } from 'class-validator';
import { DataSource, Like } from 'typeorm';
import { InventoryTransaction, Product, Supplier } from './inventory.entities';
import { applyTransfer } from './transfer';
import { weightedAverageCost } from '../billing/accounting-helpers';
import { BranchesService } from '../branches/branches.module';
import { AuthUser, CurrentUser, Roles } from '../common/auth.decorators';
import { branchScope } from '../common/branch-scope';
import { DESK_ROLES, InventoryTxType, ProductKind, Role, STAFF_ROLES } from '../common/enums';
import { BusinessRuleError } from '../common/business.error';
import { BusinessRulesConfig } from '../common/business-rules.config';
import { Employee } from '../employees/employee.entities';
import { entityRef } from '../common/value-objects';
import { AuditService, CodeService } from '../common/shared.services';

export class ProductDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty() @MaxLength(30) sku: string;
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty() @MaxLength(160) name: string;
  /** Chi nhánh giữ tồn kho; bỏ trống = chi nhánh của người tạo. */
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) branchId?: number;
  @IsEnum(ProductKind, { message: '$property phải là giá trị hợp lệ' }) kind: ProductKind;
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty() @MaxLength(20) unit: string;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(0, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) @Max(1_000_000_000) price: number;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(0, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) @Max(1_000_000) minStock: number;
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) active?: boolean;
}

export class UpdateProductDto {
  @ValidateIf((_, v) => v !== undefined) @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty() @MaxLength(160) name?: string;
  @ValidateIf((_, v) => v !== undefined) @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty() @MaxLength(20) unit?: string;
  @ValidateIf((_, v) => v !== undefined) @IsInt({ message: '$property phải là số nguyên' }) @Min(0, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) @Max(1_000_000_000) price?: number;
  @ValidateIf((_, v) => v !== undefined) @IsInt({ message: '$property phải là số nguyên' }) @Min(0, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) @Max(1_000_000) minStock?: number;
  @ValidateIf((_, v) => v !== undefined) @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) active?: boolean;
}

export class ReceiptLineDto {
  @IsInt({ message: '$property phải là số nguyên' }) productId: number;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(1, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) @Max(1_000_000) quantity: number;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(0, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) @Max(1_000_000_000) unitCost: number;
}

export class ReceiptDto {
  @IsOptional() @IsInt() @Min(1) supplierId?: number;
  @IsArray({ message: '$property phải là danh sách' }) @ArrayNotEmpty({ message: '$property không được là danh sách rỗng' }) @ValidateNested({ each: true, message: 'Mỗi phần tử của $property phải là đối tượng hợp lệ' }) @Type(() => ReceiptLineDto) lines: ReceiptLineDto[];
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) branchId?: number;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) @MaxLength(500) note?: string;
  @IsOptional() @IsString() @MaxLength(80) idempotencyKey?: string;
}

class SupplierDto {
  @IsString() @MaxLength(160) name: string;
}

class UpdateSupplierDto {
  @IsOptional() @IsString() @MaxLength(160) name?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class TransferLineDto {
  @IsInt({ message: '$property phải là số nguyên' }) productId: number;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(1, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) quantity: number;
}

export class TransferDto {
  @IsInt({ message: '$property phải là số nguyên' }) fromBranchId: number;
  @IsInt({ message: '$property phải là số nguyên' }) toBranchId: number;
  @IsArray({ message: '$property phải là danh sách' }) @ArrayNotEmpty({ message: '$property không được là danh sách rỗng' }) @ValidateNested({ each: true, message: 'Mỗi phần tử của $property phải là đối tượng hợp lệ' }) @Type(() => TransferLineDto) lines: TransferLineDto[];
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) @MaxLength(500) note?: string;
  @IsOptional() @IsString() @MaxLength(80) idempotencyKey?: string;
}

export class MovementDto {
  @IsInt({ message: '$property phải là số nguyên' }) productId: number;
  /** Bỏ trống = chi nhánh của sản phẩm (dùng để kiểm tra chéo chi nhánh). */
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) branchId?: number;
  @IsIn([InventoryTxType.USAGE, InventoryTxType.ADJUSTMENT, InventoryTxType.DAMAGE], { message: '$property phải là một trong các giá trị cho phép' }) type: InventoryTxType.USAGE | InventoryTxType.ADJUSTMENT | InventoryTxType.DAMAGE;
  /** Số lượng có dấu với ADJUSTMENT; số dương với USAGE/DAMAGE (sẽ được trừ). */
  @IsInt({ message: '$property phải là số nguyên' }) @NotEquals(0, { message: '$property phải khác $constraint1' }) quantity: number;
  @IsString({ message: '$property phải là chuỗi ký tự' }) note: string;
}

@Injectable()
export class InventoryService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly rules: BusinessRulesConfig,
    private readonly codes: CodeService,
    private readonly audit: AuditService,
    private readonly branches: BranchesService,
  ) {}

  list(kind?: ProductKind, branchId?: number | null) {
    return this.ds.manager.find(Product, {
      where: { ...(kind ? { kind } : {}), ...(branchId ? { branch: { id: branchId } } : {}) },
      order: { kind: 'ASC', name: 'ASC' },
    });
  }

  async lowStock(branchId?: number | null) {
    const all = await this.ds.manager.find(Product, { where: { active: true, ...(branchId ? { branch: { id: branchId } } : {}) } });
    return all.filter((p) => p.isLow());
  }

  suppliers(includeInactive: boolean) {
    return this.ds.manager.find(Supplier, { where: includeInactive ? {} : { active: true }, order: { name: 'ASC', id: 'ASC' } });
  }

  async saveSupplier(dto: SupplierDto | UpdateSupplierDto, user: AuthUser, id?: number) {
    return this.ds.transaction(async (m) => {
      const supplier = id === undefined ? m.create(Supplier, { active: true })
        : await m.findOne(Supplier, { where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!supplier) throw new NotFoundException('Không tìm thấy nhà cung cấp');
      if (dto.name != null) {
        supplier.name = dto.name.trim();
        if (!supplier.name) throw new BadRequestException('Nhập tên nhà cung cấp');
        supplier.normalizedName = supplier.name.toLowerCase();
      }
      if ('active' in dto && dto.active != null) supplier.active = dto.active;
      try {
        await m.save(supplier);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') throw new ConflictException('Tên nhà cung cấp đã tồn tại');
        throw error;
      }
      await this.audit.log(user, id ? 'SUPPLIER_UPDATE' : 'SUPPLIER_CREATE', 'Supplier', supplier.id, supplier.name, null, dto, m);
      return { id: supplier.id, name: supplier.name, active: supplier.active };
    });
  }

  async replenishment(branchId: number) {
    await this.branches.get(branchId);
    const to = new Date();
    const from = new Date(to.getTime() - 30 * 86_400_000);
    const rows: { productId: number; stock: number; minStock: number; consumed30d: string }[] = await this.ds.query(
      `SELECT p.id AS "productId", p.stock, p."minStock", COALESCE(SUM(-t.quantity), 0) AS "consumed30d"
       FROM products p LEFT JOIN inventory_transactions t ON t."productId" = p.id
         AND t."createdAt" >= $2 AND t."createdAt" < $3 AND t.quantity < 0 AND t.type IN ('SALE','USAGE')
         AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.code = t.reference AND i.status = 'CANCELLED')
       WHERE p."branchId" = $1 AND p.active GROUP BY p.id ORDER BY p.id`, [branchId, from, to],
    );
    return { branchId, from, to, items: rows.map((row) => {
      const consumed30d = Number(row.consumed30d);
      return { ...row, consumed30d, suggestedQty: Math.max(0, Math.max(row.minStock, consumed30d) - row.stock) };
    }) };
  }

  async create(dto: ProductDto, user: AuthUser) {
    const { branchId, ...rest } = dto;
    const branch = await this.branches.resolve(branchId, user.employeeId);
    if (await this.ds.manager.existsBy(Product, { sku: dto.sku, branch: { id: branch.id } })) {
      throw new BusinessRuleError('BR-09', `Chi nhánh ${branch.name} đã có sản phẩm mã ${dto.sku}`);
    }
    const p = await this.ds.manager.save(this.ds.manager.create(Product, { ...rest, branch }));
    await this.audit.log(user, 'PRODUCT_CREATE', 'Product', p.id, `Thêm sản phẩm ${p.sku} "${p.name}" cho ${branch.name}`, null, dto);
    return p;
  }

  /** Dòng sản phẩm phải thuộc đúng chi nhánh đang thao tác, tránh trừ/ nhập lẫn kho chi nhánh khác. */
  private assertBranch(product: Product, branchId: number | null | undefined, from?: { name: string }) {
    if (branchId && product.branch?.id !== branchId) {
      throw new BusinessRuleError('BR-09', `"${product.name}" không thuộc ${from?.name ?? 'chi nhánh này'}`);
    }
  }

  async update(id: number, dto: UpdateProductDto, user: AuthUser) {
    const p = await this.ds.manager.findOneBy(Product, { id });
    if (!p) throw new NotFoundException('Không tìm thấy sản phẩm');
    const before = { name: p.name, unit: p.unit, price: p.price, minStock: p.minStock, active: p.active };
    Object.assign(p, dto);
    const saved = await this.ds.manager.save(p);
    const priceNote = dto.price != null && dto.price !== before.price ? `: giá ${before.price} → ${dto.price}` : '';
    await this.audit.log(user, dto.price != null && dto.price !== before.price ? 'PRODUCT_PRICE' : 'PRODUCT_UPDATE', 'Product', id, `Cập nhật sản phẩm "${p.name}"${priceNote}`, before, dto);
    return saved;
  }

  /** Phiếu nhập kho (FR-18). */
  async receipt(dto: ReceiptDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const idemKey = dto.idempotencyKey?.trim() || null;
      if (idemKey) {
        await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`receipt:${idemKey}`]);
        const prev = await m.find(InventoryTransaction, { where: { idempotencyKey: idemKey } });
        if (prev.length) return { reference: prev[0].reference, branch: prev[0].product.branch, supplier: prev[0].supplier, transactions: prev, duplicate: true };
      }
      const ref = await this.codes.next('PN', m);
      const branch = await this.branches.resolve(dto.branchId, user.employeeId, m);
      const supplier = dto.supplierId == null ? null : await m.findOne(Supplier, {
        where: { id: dto.supplierId, active: true }, lock: { mode: 'pessimistic_read' },
      });
      if (dto.supplierId != null && !supplier) throw new BadRequestException('Nhà cung cấp không tồn tại hoặc đã ngừng dùng');
      const out: InventoryTransaction[] = [];
      for (const l of [...dto.lines].sort((a, b) => a.productId - b.productId)) {
        await m.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [l.productId]);
        const p = await m.findOneBy(Product, { id: l.productId });
        if (!p) throw new NotFoundException('Không tìm thấy sản phẩm');
        this.assertBranch(p, branch.id, branch);
        p.avgUnitCost = weightedAverageCost(p.stock, p.avgUnitCost ?? 0, l.quantity, l.unitCost);
        p.stock += l.quantity;
        await m.save(p);
        out.push(await m.save(m.create(InventoryTransaction, { product: p, supplier, type: InventoryTxType.RECEIPT, quantity: l.quantity, stockAfter: p.stock, unitCost: l.unitCost, note: dto.note ?? null, reference: ref, idempotencyKey: idemKey, recordedBy: user.employeeId ? entityRef<Employee>(user.employeeId) : null })));
      }
      await this.audit.log(user, 'INVENTORY_RECEIPT', 'InventoryTransaction', ref, `Phiếu nhập ${ref} tại ${branch.name}: ${out.map((t) => `${t.product.name} +${t.quantity}`).join(', ')}`, null, { lines: dto.lines, supplierId: supplier?.id }, m);
      return { reference: ref, branch, supplier, transactions: out };
    });
  }

  /** Xuất dùng cho dịch vụ, điều chỉnh kiểm kê, hàng hỏng/hết hạn (ngoại lệ 15). */
  async movement(dto: MovementDto, user: AuthUser) {
    // Điều chỉnh tồn (kiểm kê) là quyền của quầy/chủ; thợ chỉ ghi xuất dùng hoặc hàng hỏng.
    if (dto.type === InventoryTxType.ADJUSTMENT && !DESK_ROLES.includes(user.role)) {
      throw new ForbiddenException('Chỉ chủ salon hoặc lễ tân được điều chỉnh tồn kho');
    }
    if (dto.type !== InventoryTxType.ADJUSTMENT && dto.quantity <= 0) {
      throw new BadRequestException('Số lượng xuất dùng / hàng hỏng phải lớn hơn 0');
    }
    return this.ds.transaction(async (m) => {
      await m.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [dto.productId]);
      const p = await m.findOneBy(Product, { id: dto.productId });
      if (!p) throw new NotFoundException('Không tìm thấy sản phẩm');
      this.assertBranch(p, dto.branchId, p.branch);
      const delta = dto.type === InventoryTxType.ADJUSTMENT ? dto.quantity : -dto.quantity;
      if (!this.rules.allowNegativeStock && p.stock + delta < 0) throw new BusinessRuleError('BR-09', `Tồn kho "${p.name}" không đủ (còn ${p.stock})`);
      p.stock += delta;
      await m.save(p);
      const tx = await m.save(m.create(InventoryTransaction, { product: p, type: dto.type, quantity: delta, stockAfter: p.stock, unitCost: 0, note: dto.note, reference: null, recordedBy: user.employeeId ? entityRef<Employee>(user.employeeId) : null }));
      await this.audit.log(user, 'INVENTORY_' + dto.type, 'Product', p.id, `${dto.type} "${p.name}" ${delta}: ${dto.note}`, null, null, m);
      return tx;
    });
  }

  transactions(productId?: number, branchId?: number | null) {
    const product = { ...(productId ? { id: productId } : {}), ...(branchId ? { branch: { id: branchId } } : {}) };
    return this.ds.manager.find(InventoryTransaction, {
      where: productId || branchId ? { product } : {},
      order: { createdAt: 'DESC' },
      take: 200,
    });
  }

  /**
   * Phiếu chuyển kho giữa hai chi nhánh: xuất ở chi nhánh gửi, nhập ở chi nhánh nhận trong cùng một giao dịch.
   * Tổng tồn toàn hệ thống không đổi; sản phẩm chưa có ở chi nhánh nhận thì tạo dòng tồn mới cùng mã SKU.
   * ponytail: hai chân phiếu ghi bằng ADJUSTMENT + reference "PC-nnnnn" (không thêm loại mới vào InventoryTxType
   * của TV1); tách thành TRANSFER_OUT/TRANSFER_IN khi báo cáo kho cần phân biệt.
   */
  async transfer(dto: TransferDto, user: AuthUser) {
    if (dto.fromBranchId === dto.toBranchId) throw new BusinessRuleError('BR-09', 'Chi nhánh gửi và chi nhánh nhận phải khác nhau');
    return this.ds.transaction(async (m) => {
      const idemKey = dto.idempotencyKey?.trim() || null;
      if (idemKey) {
        await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`transfer:${idemKey}`]);
        const prev = await m.find(InventoryTransaction, { where: { idempotencyKey: idemKey } });
        if (prev.length) {
          const from = await this.branches.get(dto.fromBranchId, m);
          const to = await this.branches.get(dto.toBranchId, m);
          return { reference: prev[0].reference, from, to, transactions: prev, duplicate: true };
        }
      }
      const from = await this.branches.get(dto.fromBranchId, m);
      const to = await this.branches.get(dto.toBranchId, m);
      const ref = await this.codes.next('PC', m);
      const moves: InventoryTransaction[] = [];
      for (const l of [...dto.lines].sort((a, b) => a.productId - b.productId)) {
        // Đọc sku trước khi khóa theo thứ tự ID tăng dần để triệt tiêu AB-BA deadlock khi 2 chi nhánh chuyển ngược chiều.
        const peek = await m.findOneBy(Product, { id: l.productId });
        if (!peek) throw new NotFoundException('Không tìm thấy sản phẩm');
        this.assertBranch(peek, from.id, from);
        // Khởi tạo an toàn dòng đích nếu chưa tồn tại (tránh 23505 khi 2 nguồn chuyển cùng SKU sang 1 chi nhánh mới).
        await m.query(
          `INSERT INTO products ("branchId", sku, name, kind, unit, price, stock, "minStock", active)
           VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8)
           ON CONFLICT ("branchId", sku) DO NOTHING`,
          [to.id, peek.sku, peek.name, peek.kind, peek.unit, peek.price, peek.minStock, peek.active],
        );
        const destPeek = await m.findOneOrFail(Product, { where: { sku: peek.sku, branch: { id: to.id } }, select: { id: true } });
        const lockOrder = [peek.id, destPeek.id].sort((a, b) => a - b);
        for (const pid of lockOrder) {
          await m.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [pid]);
        }
        const source = await m.findOneByOrFail(Product, { id: peek.id });
        const dest = await m.findOneByOrFail(Product, { id: destPeek.id });
        applyTransfer(source, dest, l.quantity, this.rules.allowNegativeStock);
        await m.save(dest);
        await m.save(source);
        const recordedBy = user.employeeId ? entityRef<Employee>(user.employeeId) : null;
        moves.push(await m.save(m.create(InventoryTransaction, { product: source, type: InventoryTxType.ADJUSTMENT, quantity: -l.quantity, stockAfter: source.stock, unitCost: 0, reference: ref, idempotencyKey: idemKey, note: `Chuyển kho ${from.code} → ${to.code}`, recordedBy })));
        moves.push(await m.save(m.create(InventoryTransaction, { product: dest, type: InventoryTxType.ADJUSTMENT, quantity: l.quantity, stockAfter: dest.stock, unitCost: 0, reference: ref, idempotencyKey: idemKey, note: `Nhận chuyển kho ${from.code} → ${to.code}`, recordedBy })));
      }
      await this.audit.log(user, 'INVENTORY_TRANSFER', 'InventoryTransaction', ref, `Phiếu chuyển kho ${ref}: ${from.name} → ${to.name}, ${moves.length / 2} mặt hàng${dto.note ? ': ' + dto.note : ''}`, null, dto.lines, m);
      return { reference: ref, from, to, transactions: moves };
    });
  }

  /** Các phiếu chuyển kho gần đây (lấy danh sách số phiếu trước rồi mới tải đủ hai chân, tránh cắt cụt giữa chừng). */
  async transfers(branchId?: number | null) {
    const refs: { reference: string; createdAt: Date }[] = await this.ds.query(
      `SELECT t.reference, MAX(t."createdAt") AS "createdAt"
       FROM inventory_transactions t JOIN products p ON p.id = t."productId"
       WHERE t.reference LIKE 'PC-%' AND ($1::int IS NULL OR p."branchId" = $1)
       GROUP BY t.reference ORDER BY MAX(t."createdAt") DESC LIMIT 100`,
      [branchId ?? null],
    );
    if (!refs.length) return [];
    const rows = await this.ds.manager.createQueryBuilder(InventoryTransaction, 't')
      .leftJoinAndSelect('t.product', 'p')
      .leftJoinAndSelect('p.branch', 'b')
      .where('t.reference IN (:...refs)', { refs: refs.map((r) => r.reference) })
      .orderBy('t.id', 'ASC')
      .getMany();
    const byRef = new Map<string, InventoryTransaction[]>();
    for (const t of rows) byRef.set(t.reference!, [...(byRef.get(t.reference!) ?? []), t]);
    return refs.map((r) => ({ reference: r.reference, createdAt: r.createdAt, lines: byRef.get(r.reference) ?? [] }));
  }
}

@ApiTags('inventory')
@Controller('inventory')
export class InventoryController {
  constructor(private readonly svc: InventoryService) {}

  @Roles(Role.OWNER, Role.RECEPTIONIST) @Get('replenishment')
  replenishment(@Query('branchId', ParseIntPipe) branchId: number, @CurrentUser() u: AuthUser) {
    branchScope(u, branchId);
    return this.svc.replenishment(branchId);
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST) @Get('suppliers')
  suppliers(@Query('includeInactive') include: string | undefined, @CurrentUser() user: AuthUser) {
    return this.svc.suppliers(user.role === Role.OWNER && include === 'true');
  }

  @Roles(Role.OWNER) @Post('suppliers')
  createSupplier(@Body() dto: SupplierDto, @CurrentUser() user: AuthUser) { return this.svc.saveSupplier(dto, user); }

  @Roles(Role.OWNER) @Patch('suppliers/:id')
  updateSupplier(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateSupplierDto, @CurrentUser() user: AuthUser) {
    return this.svc.saveSupplier(dto, user, id);
  }

  @Roles(...STAFF_ROLES) @Get('products')
  list(@CurrentUser() u: AuthUser, @Query('kind') kind?: ProductKind, @Query('branchId') branchId?: string) {
    return this.svc.list(kind, branchScope(u, branchId));
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST) @Get('low-stock')
  low(@CurrentUser() u: AuthUser, @Query('branchId') branchId?: string) {
    return this.svc.lowStock(branchScope(u, branchId));
  }

  @Roles(Role.OWNER) @Post('products')
  create(@Body() dto: ProductDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(dto, u);
  }

  @Roles(Role.OWNER) @Patch('products/:id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateProductDto, @CurrentUser() u: AuthUser) {
    return this.svc.update(id, dto, u);
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST) @Post('receipts')
  receipt(@Body() dto: ReceiptDto, @CurrentUser() u: AuthUser) {
    return this.svc.receipt({ ...dto, branchId: branchScope(u, dto.branchId) ?? undefined }, u);
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST, Role.STYLIST, Role.ASSISTANT) @Post('movements')
  movement(@Body() dto: MovementDto, @CurrentUser() u: AuthUser) {
    return this.svc.movement({ ...dto, branchId: branchScope(u, dto.branchId) ?? undefined }, u);
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST) @Get('transactions')
  transactions(@CurrentUser() u: AuthUser, @Query('productId', new ParseIntPipe({ optional: true })) productId?: number, @Query('branchId') branchId?: string) {
    return this.svc.transactions(productId, branchScope(u, branchId));
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST) @Post('transfers')
  transfer(@Body() dto: TransferDto, @CurrentUser() u: AuthUser) {
    branchScope(u, dto.fromBranchId); // nhân viên chỉ chuyển hàng đi từ kho chi nhánh mình
    return this.svc.transfer(dto, u);
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST) @Get('transfers')
  transfers(@CurrentUser() u: AuthUser, @Query('branchId') branchId?: string) {
    return this.svc.transfers(branchScope(u, branchId));
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Product, InventoryTransaction, Supplier])],
  controllers: [InventoryController],
  providers: [InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}
