import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { InjectDataSource, TypeOrmModule } from '@nestjs/typeorm';
import { ApiTags } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsString, Matches, MaxLength, NotEquals } from 'class-validator';
import { DataSource } from 'typeorm';
import { Employee, PayrollAdjustment } from '../employees/employee.entities';
import { AuthUser, CurrentUser, Roles } from '../common/auth.decorators';
import { Role } from '../common/enums';
import { AuditService } from '../common/shared.services';
import { vnDateString, vnDayRange } from '../common/time';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export class AdjustmentDto {
  @IsInt({ message: '$property phải là số nguyên' }) employeeId: number;
  @Matches(MONTH, { message: 'Tháng phải có dạng YYYY-MM' }) month: string;
  /** Âm = trừ (phạt, tạm ứng), dương = cộng (thưởng, phụ cấp). */
  @IsInt({ message: '$property phải là số nguyên' }) @NotEquals(0, { message: '$property phải khác $constraint1' }) amount: number;
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: '$property không được để trống' }) @MaxLength(200, { message: '$property không được vượt quá $constraint1 ký tự' }) description: string;
}

/**
 * Bảng lương tháng = lương cơ bản + hoa hồng đã chốt + các khoản điều chỉnh.
 * ponytail: lương cơ bản cố định cả tháng, nghỉ không lương/đi muộn nhập tay bằng khoản điều chỉnh; chưa có chấm công thực tế.
 */
@Injectable()
export class PayrollService {
  constructor(@InjectDataSource() private readonly ds: DataSource, private readonly audit: AuditService) {}

  private month(q?: string) {
    const m = q ?? vnDateString(new Date()).slice(0, 7);
    if (!MONTH.test(m)) throw new BadRequestException('Tháng phải có dạng YYYY-MM');
    return m;
  }

  /** Mỗi nhân viên (không tính chủ, bỏ người đã nghỉ nếu tháng đó không phát sinh gì) một dòng. */
  async rows(monthQ?: string, employeeId?: number) {
    const month = this.month(monthQ);
    const [y, mm] = month.split('-').map(Number);
    const from = `${month}-01`;
    const to = `${month}-${String(new Date(Date.UTC(y, mm, 0)).getUTCDate()).padStart(2, '0')}`;
    const rows: any[] = await this.ds.query(
      `SELECT e.id "employeeId", e.code, e."fullName", e.position, e.status, e."baseSalary",
         COALESCE((SELECT SUM(c.amount) FROM commission_lines c WHERE c."employeeId" = e.id AND c."earnedAt" >= $1 AND c."earnedAt" < $2), 0) commission,
         COALESCE((SELECT SUM(a.amount) FROM payroll_adjustments a WHERE a."employeeId" = e.id AND a.month = $3), 0) adjustments,
         (SELECT COUNT(*) FROM work_shifts s WHERE s."employeeId" = e.id AND s.status = 'SCHEDULED' AND s.date >= $4 AND s.date <= $5) shifts
       FROM employees e WHERE e.position <> 'OWNER' ${employeeId ? 'AND e.id = $6' : ''} ORDER BY e.id`,
      [vnDayRange(from).from, vnDayRange(to).to, month, from, to, ...(employeeId ? [employeeId] : [])],
    );
    return rows
      .map((r) => {
        const o = { ...r, baseSalary: Number(r.baseSalary), commission: Number(r.commission), adjustments: Number(r.adjustments), shifts: Number(r.shifts) };
        return { ...o, month, net: o.baseSalary + o.commission + o.adjustments };
      })
      .filter((r) => employeeId || r.status !== 'INACTIVE' || r.commission || r.adjustments);
  }

  /** Một nhân viên kèm danh sách khoản điều chỉnh. */
  async detail(employeeId: number, monthQ?: string) {
    const [row] = await this.rows(monthQ, employeeId);
    if (!row) throw new NotFoundException('Không tìm thấy nhân viên');
    const adjustmentList = await this.ds.manager.find(PayrollAdjustment, { where: { employee: { id: employeeId }, month: row.month }, order: { id: 'DESC' } });
    return { ...row, adjustmentList: adjustmentList.map((a) => ({ id: a.id, amount: a.amount, description: a.description, createdBy: a.createdBy, createdAt: a.createdAt })) };
  }

  async addAdjustment(dto: AdjustmentDto, user: AuthUser) {
    const emp = await this.ds.manager.findOneBy(Employee, { id: dto.employeeId });
    if (!emp) throw new NotFoundException('Không tìm thấy nhân viên');
    const a = await this.ds.manager.save(this.ds.manager.create(PayrollAdjustment, { employee: emp, month: dto.month, amount: dto.amount, description: dto.description.trim(), createdBy: user.name }));
    await this.audit.log(user, 'PAYROLL_ADJUST', 'PayrollAdjustment', a.id, `${dto.amount > 0 ? 'Cộng' : 'Trừ'} ${Math.abs(dto.amount)} lương ${dto.month} của ${emp.fullName}: ${a.description}`);
    return this.detail(emp.id, dto.month);
  }

  async removeAdjustment(id: number, user: AuthUser) {
    const a = await this.ds.manager.findOneBy(PayrollAdjustment, { id });
    if (!a) throw new NotFoundException('Không tìm thấy khoản điều chỉnh');
    await this.ds.manager.remove(a);
    await this.audit.log(user, 'PAYROLL_ADJUST_REMOVE', 'PayrollAdjustment', id, `Xóa khoản ${a.amount} lương ${a.month} của ${a.employee.fullName}: ${a.description}`);
    return this.detail(a.employee.id, a.month);
  }
}

@ApiTags('payroll')
@Controller('payroll')
export class PayrollController {
  constructor(private readonly svc: PayrollService) {}

  @Roles(Role.OWNER) @Get()
  list(@Query('month') month?: string) {
    return this.svc.rows(month);
  }

  /** Nhân viên xem lương của chính mình. */
  @Roles(Role.STYLIST, Role.ASSISTANT, Role.RECEPTIONIST) @Get('mine')
  mine(@CurrentUser() u: AuthUser, @Query('month') month?: string) {
    return this.svc.detail(u.employeeId!, month);
  }

  @Roles(Role.OWNER) @Get(':employeeId')
  one(@Param('employeeId', ParseIntPipe) id: number, @Query('month') month?: string) {
    return this.svc.detail(id, month);
  }

  @Roles(Role.OWNER) @Post('adjustments')
  add(@Body() dto: AdjustmentDto, @CurrentUser() u: AuthUser) {
    return this.svc.addAdjustment(dto, u);
  }

  @Roles(Role.OWNER) @Delete('adjustments/:id')
  remove(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    return this.svc.removeAdjustment(id, u);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Employee, PayrollAdjustment])],
  controllers: [PayrollController],
  providers: [PayrollService],
})
export class PayrollModule {}
