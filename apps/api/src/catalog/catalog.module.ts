import { Body, ConflictException, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { InjectDataSource, InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { ApiTags, OmitType, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayUnique, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { DataSource, In, MoreThanOrEqual, Repository } from 'typeorm';
import { ClosedDay } from '../appointments/appointment.entities';
import { BranchesService } from '../branches/branches.module';
import { Product, ServiceMaterial } from '../inventory/inventory.entities';
import { BusinessRulesConfig } from '../common/business-rules.config';
import { isValidVnDate, VN_DATE_RE, vnDateString, vnDayRange } from '../common/time';
import { Branch, BranchStatus } from '../branches/branch.entity';
import { SalonService } from './service.entity';
import { BranchServiceOverride } from './branch-service-override.entity';
import { entityRef } from '../common/value-objects';
import { Employee } from '../employees/employee.entities';
import { AuthUser, CurrentUser, Public, Roles } from '../common/auth.decorators';
import { AppointmentStatus, BLOCKING_STATUSES, CommissionMode, EmployeePosition, EmployeeStatus, DESK_ROLES, EQUIPMENT_KINDS, Role, ServiceStatus } from '../common/enums';
import { AuditService } from '../common/shared.services';

export class ServiceDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) code: string;
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: '$property không được để trống' }) @MaxLength(120, { message: '$property không được vượt quá $constraint1 ký tự' }) name: string;
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: '$property không được để trống' }) @MaxLength(40, { message: '$property không được vượt quá $constraint1 ký tự' }) category: string;
  @IsOptional() @IsIn(['LONG', 'SHORT', 'ALL'], { message: '$property phải là một trong các giá trị cho phép' }) audience?: string;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(0, { message: 'Giá không được âm (BR-06)' }) @Max(1_000_000_000) basePrice: number;
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) priceFrom?: boolean;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(5, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) @Max(600) durationMinutes: number;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) description?: string;
  @IsOptional() @IsEnum(ServiceStatus, { message: '$property phải là giá trị hợp lệ' }) status?: ServiceStatus;
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) needsAssistant?: boolean;
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) @Min(0, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) @Max(600) assistantMinutes?: number;
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) @Min(0) @Max(600) processingStartMin?: number;
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) @Min(0) @Max(600) processingDurationMin?: number;
  @IsOptional() @IsNumber({}, { message: '$property phải là số' }) @Min(0, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) @Max(1, { message: '$property phải nhỏ hơn hoặc bằng $constraint1' }) commissionRate?: number;
  @IsOptional() @IsEnum(CommissionMode, { message: '$property phải là giá trị hợp lệ' }) commissionMode?: CommissionMode;
  @IsOptional() @IsNumber({}, { message: '$property phải là số' }) @Min(0, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) @Max(1, { message: '$property phải nhỏ hơn hoặc bằng $constraint1' }) leadShare?: number;
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) @Min(0, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) @Max(1_000_000_000) assistantFixedFee?: number;
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) depositRequired?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(365) recallDays?: number | null;
  @IsOptional() @IsIn(Object.keys(EQUIPMENT_KINDS), { message: '$property phải là một trong các giá trị cho phép' }) requiredEquipment?: string | null;
}

export class UpdateServiceDto extends PartialType(OmitType(ServiceDto, ['code'] as const)) {}

export class MaterialLineDto {
  @IsInt({ message: '$property phải là số nguyên' }) productId: number;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(1, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) quantity: number;
  @IsOptional() @IsBoolean() scalesWithHair?: boolean;
}

export class SetMaterialsDto {
  @IsArray({ message: '$property phải là danh sách' }) @ValidateNested({ each: true, message: 'Mỗi phần tử của $property phải là đối tượng hợp lệ' }) @Type(() => MaterialLineDto)
  @ArrayUnique((l: MaterialLineDto) => l.productId, { message: 'Mỗi vật tư chỉ khai báo một dòng' })
  materials: MaterialLineDto[];
}

export class ClosedDayDto {
  @Matches(VN_DATE_RE, { message: '$property phải đúng định dạng YYYY-MM-DD' }) date: string;
  /** Chi nhánh nghỉ; bỏ trống = chi nhánh mặc định. */
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) branchId?: number;
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: '$property không được để trống' }) @MaxLength(200) reason: string;
}

export class BranchServicePriceDto {
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000) price?: number | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

/** Trường nội bộ (hoa hồng) không trả cho khách và người chưa đăng nhập. */
const INTERNAL_FIELDS = ['commissionRate', 'commissionMode', 'leadShare', 'assistantFixedFee'] as const;

@Injectable()
export class CatalogService {
  constructor(
    @InjectRepository(SalonService) private readonly services: Repository<SalonService>,
    @InjectRepository(Employee) private readonly employees: Repository<Employee>,
    @InjectDataSource() private readonly ds: DataSource,
    private readonly audit: AuditService,
    private readonly rules: BusinessRulesConfig,
    private readonly branches: BranchesService,
  ) {}

  private static isStaff(u: AuthUser | null): u is AuthUser {
    return !!u && u.role !== Role.CUSTOMER;
  }

  private static view(s: SalonService, u: AuthUser | null) {
    if (CatalogService.isStaff(u)) return s;
    const copy: Record<string, unknown> = { ...s };
    for (const f of INTERNAL_FIELDS) delete copy[f];
    return copy;
  }

  /** `all=true` (kèm dịch vụ ngừng) chỉ dành cho quản lý/lễ tân; khách và người ẩn danh chỉ thấy dịch vụ đang bán, không có hoa hồng. */
  async list(includeAll: boolean, u: AuthUser | null) {
    const desk = !!u && DESK_ROLES.includes(u.role);
    const rows = await this.services.find({
      where: includeAll && desk ? {} : { status: ServiceStatus.ACTIVE },
      order: { audience: 'ASC', category: 'ASC', basePrice: 'ASC' },
    });
    return rows.map((s) => CatalogService.view(s, u));
  }

  async get(id: number, u: AuthUser | null = null) {
    const s = await this.services.findOne({ where: { id } });
    if (!s || (!CatalogService.isStaff(u) && s.status !== ServiceStatus.ACTIVE)) throw new NotFoundException('Không tìm thấy dịch vụ');
    return CatalogService.view(s, u);
  }

  // ---------------------------------------------------------------- Định mức vật tư (FR-18)

  listMaterials(serviceId: number) {
    return this.ds.manager.find(ServiceMaterial, { where: { service: { id: serviceId } }, order: { id: 'ASC' } });
  }

  /** Thay toàn bộ định mức của dịch vụ; kho tự trừ theo định mức khi hóa đơn thanh toán xong. */
  async setMaterials(serviceId: number, dto: SetMaterialsDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const service = await m.findOne(SalonService, { where: { id: serviceId }, lock: { mode: 'pessimistic_write' } });
      if (!service) throw new NotFoundException('Không tìm thấy dịch vụ');
      const products = await m.findBy(Product, { id: In(dto.materials.map((l) => l.productId)) });
      if (products.length !== dto.materials.length) throw new NotFoundException('Có vật tư không tồn tại');
      await m.delete(ServiceMaterial, { service: { id: serviceId } });
      for (const l of dto.materials) await m.save(m.create(ServiceMaterial, { service, product: products.find((p) => p.id === l.productId)!, quantity: l.quantity, scalesWithHair: l.scalesWithHair ?? false }));
      await this.audit.log(user, 'SERVICE_MATERIALS', 'Service', serviceId, `Định mức vật tư "${service.name}": ${dto.materials.map((l) => `${products.find((p) => p.id === l.productId)!.name} ×${l.quantity}`).join(', ') || 'không có'}`, null, dto.materials, m);
      return m.find(ServiceMaterial, { where: { service: { id: serviceId } }, order: { id: 'ASC' } });
    });
  }

  // ---------------------------------------------------------------- Ngày nghỉ lễ / đóng cửa (FR-05)

  listClosedDays(fromToday: boolean, branchId?: number | null) {
    return this.ds.manager.find(ClosedDay, {
      where: { ...(fromToday ? { date: MoreThanOrEqual(vnDateString(new Date())) } : {}), ...(branchId ? { branch: { id: branchId } } : {}) },
      order: { date: 'ASC' },
    });
  }

  /** Đặt ngày đóng cửa của một chi nhánh; không tự hủy lịch đã đặt mà trả số lịch bị ảnh hưởng để lễ tân liên hệ khách. */
  async addClosedDay(dto: ClosedDayDto, user: AuthUser) {
    if (!isValidVnDate(dto.date)) throw new ConflictException('Ngày nghỉ không hợp lệ');
    return this.ds.transaction(async (m) => {
      const { branchId, ...rest } = dto;
      const branch = await this.branches.resolve(branchId, user.employeeId, m);
      if (await m.existsBy(ClosedDay, { date: dto.date, branch: { id: branch.id } })) {
        throw new ConflictException('Ngày này đã được đặt là ngày nghỉ của chi nhánh');
      }
      const day = await m.save(ClosedDay, m.create(ClosedDay, { ...rest, branch }));
      const { from, to } = vnDayRange(dto.date);
      const affected = await m.query(
        `SELECT a.id, a.code, a."startAt" FROM appointments a WHERE a."startAt" >= $1 AND a."startAt" < $2 AND a."branchId" = $3 AND a.status = ANY($4) ORDER BY a."startAt"`,
        [from, to, branch.id, BLOCKING_STATUSES.filter((x) => x !== AppointmentStatus.CHECKED_IN && x !== AppointmentStatus.IN_SERVICE)],
      );
      await this.audit.log(user, 'CLOSED_DAY_ADD', 'ClosedDay', day.id, `Đặt ngày nghỉ ${dto.date} tại ${branch.name}: ${dto.reason} (${affected.length} lịch đã đặt bị ảnh hưởng)`, null, null, m);
      return { ...day, affectedAppointments: affected };
    });
  }

  async removeClosedDay(id: number, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const day = await m.findOneBy(ClosedDay, { id });
      if (!day) throw new NotFoundException('Không tìm thấy ngày nghỉ');
      await m.delete(ClosedDay, id);
      await this.audit.log(user, 'CLOSED_DAY_REMOVE', 'ClosedDay', id, `Bỏ ngày nghỉ ${day.date}`, null, null, m);
      return { ok: true };
    });
  }

  /** Thông tin công khai của salon, lấy từ cấu hình nghiệp vụ để không lệch giá trị mặc định. */
  salonInfo() {
    const r = this.rules;
    return {
      name: r.salonName, openTime: r.openTime, closeTime: r.closeTime, hotline: r.hotline, address: r.address,
      cancelLockHours: r.cancelLockHours, graceMinutes: r.graceMinutes,
      depositRate: r.depositRate, depositMinAmount: r.depositMinAmount, depositHoldHours: r.depositHoldHours, checkInEarlyMinutes: r.checkInEarlyMinutes,
    };
  }

  async create(dto: ServiceDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const s = await m.save(SalonService, m.create(SalonService, dto));
      await this.audit.log(user, 'SERVICE_CREATE', 'Service', s.id, `Thêm dịch vụ "${s.name}"`, null, s, m);
      return s;
    });
  }

  /** Cập nhật dịch vụ; đổi giá/hoa hồng được ghi audit, hóa đơn cũ không bị ảnh hưởng (BR-07, BR-08). */
  async update(id: number, dto: UpdateServiceDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const s = await m.findOne(SalonService, { where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!s) throw new NotFoundException('Không tìm thấy dịch vụ');
      const before = { ...s };
      Object.assign(s, dto);
      const saved = await m.save(SalonService, s);
      const changes: string[] = [];
      if (dto.basePrice != null && dto.basePrice !== before.basePrice) changes.push(`giá ${before.basePrice} → ${dto.basePrice}`);
      if (dto.commissionRate != null && dto.commissionRate !== before.commissionRate) changes.push(`quỹ hoa hồng ${before.commissionRate} → ${dto.commissionRate}`);
      if (dto.leadShare != null && dto.leadShare !== before.leadShare) changes.push(`tỷ lệ thợ chính ${before.leadShare} → ${dto.leadShare}`);
      if (dto.status && dto.status !== before.status) changes.push(`trạng thái ${before.status} → ${dto.status}`);
      await this.audit.log(user, 'SERVICE_UPDATE', 'Service', id, `Cập nhật "${s.name}"${changes.length ? ': ' + changes.join(', ') : ''}`, before, saved, m);
      return saved;
    });
  }

  /** Stylist hiển thị công khai trên website khách hàng. */
  async publicStylists() {
    const list = await this.employees.find({
      where: { position: In([EmployeePosition.STYLIST]), status: EmployeeStatus.ACTIVE, publicProfile: true, branch: { status: BranchStatus.ACTIVE } },
      relations: { skills: true },
      order: { id: 'ASC' },
    });
    return list.map((e) => ({
      id: e.id,
      fullName: e.fullName,
      level: e.level,
      bio: e.bio,
      branchId: e.branch?.id ?? null,
      skills: e.skills.filter((s) => s.status === ServiceStatus.ACTIVE).map((s) => ({ id: s.id, name: s.name, category: s.category })),
    }));
  }

  // ---------------------------------------------------------------- Ghi đè giá dịch vụ theo chi nhánh

  listBranchOverrides(branchId: number) {
    return this.ds.getRepository(BranchServiceOverride).find({ where: { branch: { id: branchId } }, order: { id: 'ASC' } });
  }

  async setBranchOverride(branchId: number, serviceId: number, dto: BranchServicePriceDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const [branch, service] = await Promise.all([
        m.findOneBy(Branch, { id: branchId }),
        m.findOneBy(SalonService, { id: serviceId }),
      ]);
      if (!branch) throw new NotFoundException('Không tìm thấy chi nhánh');
      if (!service) throw new NotFoundException('Không tìm thấy dịch vụ');
      let ov = await m.findOne(BranchServiceOverride, { where: { branch: { id: branchId }, service: { id: serviceId } } });
      if (!ov) ov = m.create(BranchServiceOverride, { branch: entityRef<Branch>(branchId), service: entityRef<SalonService>(serviceId), price: null, active: true });
      if (dto.price !== undefined) ov.price = dto.price;
      if (dto.active !== undefined) ov.active = dto.active;
      const saved = await m.save(ov);
      await this.audit.log(user, 'BRANCH_SERVICE_PRICE', 'BranchServiceOverride', saved.id, `Cấu hình "${service.name}" tại ${branch.name}: giá=${ov.price ?? 'mặc định'}, active=${ov.active}`, null, dto, m);
      return m.findOneByOrFail(BranchServiceOverride, { id: saved.id });
    });
  }

  async deleteBranchOverride(branchId: number, serviceId: number, user: AuthUser) {
    const repo = this.ds.getRepository(BranchServiceOverride);
    const ov = await repo.findOne({ where: { branch: { id: branchId }, service: { id: serviceId } } });
    if (!ov) throw new NotFoundException('Không tìm thấy cấu hình giá riêng');
    await repo.delete(ov.id);
    await this.audit.log(user, 'BRANCH_SERVICE_PRICE_DEL', 'BranchServiceOverride', ov.id, `Xóa giá riêng chi nhánh #${branchId} cho dịch vụ #${serviceId}`, null, null);
    return { ok: true };
  }
}

@ApiTags('catalog')
@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Public() @Get('services')
  list(@CurrentUser() u: AuthUser | null, @Query('all') all?: string) {
    return this.catalog.list(all === 'true', u);
  }

  @Public() @Get('services/:id')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser | null) {
    return this.catalog.get(id, u);
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST) @Get('services/:id/materials')
  materials(@Param('id', ParseIntPipe) id: number) {
    return this.catalog.listMaterials(id);
  }

  @Roles(Role.OWNER) @Put('services/:id/materials')
  setMaterials(@Param('id', ParseIntPipe) id: number, @Body() dto: SetMaterialsDto, @CurrentUser() user: AuthUser) {
    return this.catalog.setMaterials(id, dto, user);
  }

  @Public() @Get('closed-days')
  closedDays(
    @Query('branchId', new ParseIntPipe({ optional: true })) branchId?: number,
    @Query('includePast') includePast?: string,
  ) {
    return this.catalog.listClosedDays(includePast !== 'true', branchId ?? null);
  }

  @Roles(Role.OWNER) @Post('closed-days')
  addClosedDay(@Body() dto: ClosedDayDto, @CurrentUser() user: AuthUser) {
    return this.catalog.addClosedDay(dto, user);
  }

  @Roles(Role.OWNER) @Delete('closed-days/:id')
  removeClosedDay(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.catalog.removeClosedDay(id, user);
  }

  @Roles(Role.OWNER) @Post('services')
  create(@Body() dto: ServiceDto, @CurrentUser() user: AuthUser) {
    return this.catalog.create(dto, user);
  }

  @Roles(Role.OWNER) @Patch('services/:id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateServiceDto, @CurrentUser() user: AuthUser) {
    return this.catalog.update(id, dto, user);
  }

  @Public() @Get('stylists')
  stylists() {
    return this.catalog.publicStylists();
  }

  @Public() @Get('branches/:branchId/service-prices')
  branchPrices(@Param('branchId', ParseIntPipe) branchId: number) {
    return this.catalog.listBranchOverrides(branchId);
  }

  @Roles(Role.OWNER) @Put('branches/:branchId/service-prices/:serviceId')
  setBranchPrice(@Param('branchId', ParseIntPipe) branchId: number, @Param('serviceId', ParseIntPipe) serviceId: number, @Body() dto: BranchServicePriceDto, @CurrentUser() user: AuthUser) {
    return this.catalog.setBranchOverride(branchId, serviceId, dto, user);
  }

  @Roles(Role.OWNER) @Delete('branches/:branchId/service-prices/:serviceId')
  delBranchPrice(@Param('branchId', ParseIntPipe) branchId: number, @Param('serviceId', ParseIntPipe) serviceId: number, @CurrentUser() user: AuthUser) {
    return this.catalog.deleteBranchOverride(branchId, serviceId, user);
  }

  @Public() @Get('salon-info')
  info() {
    return this.catalog.salonInfo();
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([SalonService, BranchServiceOverride, Employee, ClosedDay, ServiceMaterial, Product])],
  controllers: [CatalogController],
  providers: [CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
