import { Body, Controller, Get, Global, Injectable, Module, NotFoundException, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { InjectDataSource, TypeOrmModule } from '@nestjs/typeorm';
import { ApiTags, PartialType } from '@nestjs/swagger';
import { IsEnum, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';
import { DataSource, EntityManager } from 'typeorm';
import { Branch, BranchStatus } from './branch.entity';
import { Employee } from '../employees/employee.entities';
import { AuthUser, CurrentUser, Public, Roles } from '../common/auth.decorators';
import { Role } from '../common/enums';
import { BusinessRuleError } from '../common/business.error';
import { AuditService, CodeService } from '../common/shared.services';
import { minutesOf } from '../common/time';
import { PHONE_MSG, PHONE_RE } from '../common/validation';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class BranchDto {
  @IsString() @IsNotEmpty() @MaxLength(120) name: string;
  @IsString() @IsNotEmpty() @MaxLength(200) address: string;
  @IsOptional() @Matches(PHONE_RE, { message: PHONE_MSG }) phone?: string;
  @Matches(TIME) openTime: string;
  @Matches(TIME) closeTime: string;
  @IsOptional() @IsEnum(BranchStatus) status?: BranchStatus;
}

export class UpdateBranchDto {
  @ValidateIf((_, v) => v !== undefined) @IsString() @IsNotEmpty() @MaxLength(120) name?: string;
  @ValidateIf((_, v) => v !== undefined) @IsString() @IsNotEmpty() @MaxLength(200) address?: string;
  @IsOptional() @Matches(PHONE_RE, { message: PHONE_MSG }) phone?: string | null;
  @ValidateIf((_, v) => v !== undefined) @Matches(TIME) openTime?: string;
  @ValidateIf((_, v) => v !== undefined) @Matches(TIME) closeTime?: string;
  @ValidateIf((_, v) => v !== undefined) @IsEnum(BranchStatus) status?: BranchStatus;
}

@Injectable()
export class BranchesService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly codes: CodeService,
    private readonly audit: AuditService,
  ) {}

  list(includeInactive = false) {
    return this.ds.manager.find(Branch, { where: includeInactive ? {} : { status: BranchStatus.ACTIVE }, order: { id: 'ASC' } });
  }

  async get(id: number, m: EntityManager = this.ds.manager): Promise<Branch> {
    const b = await m.findOneBy(Branch, { id });
    if (!b) throw new NotFoundException('Không tìm thấy chi nhánh');
    return b;
  }

  /** Chi nhánh mặc định (chi nhánh còn hoạt động đầu tiên): nơi gán dữ liệu cũ và khách chưa chọn chi nhánh. */
  async defaultBranch(m: EntityManager = this.ds.manager): Promise<Branch> {
    const b = await m.findOne(Branch, { where: { status: BranchStatus.ACTIVE }, order: { id: 'ASC' } });
    if (!b) throw new BusinessRuleError('BRANCH', 'Chưa có chi nhánh nào đang hoạt động — tạo chi nhánh trước');
    return b;
  }

  /** Chi nhánh ngừng hoạt động thì không nhận lịch mới hay báo khung giờ trống. */
  assertOpen(branch: Branch): void {
    if (!branch.isOpen()) throw new BusinessRuleError('BRANCH', `Chi nhánh ${branch.name} đã ngừng hoạt động — không nhận lịch`);
  }

  /** Chi nhánh theo id truyền vào → chi nhánh của nhân viên đang thao tác → chi nhánh mặc định. */
  async resolve(id?: number | null, employeeId?: number | null, m: EntityManager = this.ds.manager): Promise<Branch> {
    if (id) return this.get(id, m);
    if (employeeId) {
      const e = await m.findOne(Employee, { where: { id: employeeId } });
      if (e?.branch) return e.branch;
    }
    return this.defaultBranch(m);
  }

  private validate(openTime: string, closeTime: string) {
    if (minutesOf(closeTime) <= minutesOf(openTime)) throw new BusinessRuleError('BRANCH', 'Giờ đóng cửa phải sau giờ mở cửa');
  }

  async create(dto: BranchDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      this.validate(dto.openTime, dto.closeTime);
      const b = await m.save(m.create(Branch, { ...dto, code: await this.codes.next('CN', m, 2) }));
      await this.audit.log(user, 'BRANCH_CREATE', 'Branch', b.id, `Thêm chi nhánh ${b.code} ${b.name}`, null, dto, m);
      return b;
    });
  }

  async update(id: number, dto: UpdateBranchDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const b = await m.findOne(Branch, { where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!b) throw new NotFoundException('Không tìm thấy chi nhánh');
      const before = { name: b.name, address: b.address, phone: b.phone, openTime: b.openTime, closeTime: b.closeTime, status: b.status };
      if (dto.status === BranchStatus.INACTIVE && b.status === BranchStatus.ACTIVE) {
        const activeCount = await m.count(Branch, { where: { status: BranchStatus.ACTIVE } });
        if (activeCount <= 1) throw new BusinessRuleError('BRANCH', 'Phải còn ít nhất một chi nhánh đang hoạt động');
      }
      Object.assign(b, dto);
      this.validate(b.openTime, b.closeTime);
      const saved = await m.save(b);
      await this.audit.log(user, 'BRANCH_UPDATE', 'Branch', id, `Cập nhật chi nhánh ${saved.code} ${saved.name}`, before, dto, m);
      return saved;
    });
  }
}

@ApiTags('branches')
@Controller('branches')
export class BranchesController {
  constructor(private readonly svc: BranchesService) {}

  /** Danh sách chi nhánh đang hoạt động (công khai cho trang đặt lịch). */
  @Public() @Get()
  list() {
    return this.svc.list();
  }

  @Roles(Role.OWNER) @Get('all')
  all() {
    return this.svc.list(true);
  }

  @Roles(Role.OWNER) @Post()
  create(@Body() dto: BranchDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(dto, u);
  }

  @Roles(Role.OWNER) @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateBranchDto, @CurrentUser() u: AuthUser) {
    return this.svc.update(id, dto, u);
  }
}

/** Chi nhánh là khái niệm nền: các module khác chỉ cần đọc chi nhánh của dữ liệu mình tạo. */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([Branch])],
  controllers: [BranchesController],
  providers: [BranchesService],
  exports: [BranchesService],
})
export class BranchesModule {}
