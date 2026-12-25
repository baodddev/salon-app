import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, OnModuleInit, Post, Put, Query } from '@nestjs/common';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { JwtService } from '@nestjs/jwt';
import { DataSource, IsNull } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { UserAccount } from '../auth/user-account.entity';
import { Employee, WorkShift } from '../employees/employee.entities';
import { AuthUser, CurrentUser, Roles } from '../common/auth.decorators';
import { EmployeeStatus, Role, ShiftStatus } from '../common/enums';
import { RateLimit } from '../common/rate-limit';
import { addMinutes, vnDateString, vnDateTime } from '../common/time';
import { AuditService } from '../common/shared.services';
import { AttendancePin, AttendancePolicy, AttendanceRecord } from './attendance.entities';
import { attendanceForShift } from './attendance-calculation';

const PAID = [Role.RECEPTIONIST, Role.BRANCH_MANAGER, Role.STYLIST, Role.ASSISTANT];
const DESK = [Role.OWNER, Role.RECEPTIONIST];
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const QR_AUDIENCE = 'salon-attendance';
const QR_LIFETIME_SECONDS = 60;
type QrClaims = { employeeId: number; branchId: number; date: string; checkout: boolean };

function shiftTime(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

class PinDto {
  @Matches(/^\d{6}$/) pin: string;
}
class SetPinDto extends PinDto {
  @IsString() @MaxLength(200) currentPassword: string;
}
class PunchDto {
  @IsOptional() @IsString() @MaxLength(20) employeeCode?: string;
  @IsOptional() @Matches(/^\d{6}$/) pin?: string;
  @IsOptional() @IsString() @MaxLength(1024) qrToken?: string;
}
class QrDto {
  @IsBoolean() checkout: boolean;
}

@Injectable()
export class AttendanceService implements OnModuleInit {
  private readonly failures = new Map<string, { count: number; expires: number }>();

  constructor(private readonly ds: DataSource, private readonly audit: AuditService, private readonly jwt: JwtService) {}

  async onModuleInit() {
    await this.ds.createQueryBuilder().insert().into(AttendancePolicy)
      .values({ id: 1, effectiveDate: vnDateString(addMinutes(new Date(), 1440)) }).orIgnore().execute();
  }

  async effectiveDate() {
    return (await this.ds.manager.findOneByOrFail(AttendancePolicy, { id: 1 })).effectiveDate;
  }

  async setPin(dto: SetPinDto, user: AuthUser) {
    const account = await this.ds.manager.createQueryBuilder(UserAccount, 'account')
      .addSelect('account.passwordHash').leftJoinAndSelect('account.employee', 'employee')
      .where('account.id = :id', { id: user.accountId }).getOne();
    if (!account?.employee || !await bcrypt.compare(dto.currentPassword, account.passwordHash)) {
      throw new ForbiddenException('Mật khẩu hiện tại không đúng');
    }
    const employeeId = account.employee.id;
    const pinHash = await bcrypt.hash(dto.pin, 10);
    await this.ds.transaction(async (m) => {
      await m.query('SELECT id FROM employees WHERE id = $1 FOR UPDATE', [employeeId]);
      await m.upsert(AttendancePin, { employeeId, pinHash }, ['employeeId']);
    });
    return { pinConfigured: true };
  }

  async mine(user: AuthUser, month = vnDateString(new Date()).slice(0, 7)) {
    if (!MONTH.test(month)) throw new BadRequestException('Tháng phải có dạng YYYY-MM');
    const [year, monthNumber] = month.split('-').map(Number);
    const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    const now = new Date();
    const effectiveDate = await this.effectiveDate();
    const [shifts, records, pinConfigured] = await Promise.all([
      this.ds.manager.createQueryBuilder(WorkShift, 'shift').leftJoinAndSelect('shift.branch', 'branch')
        .where('shift."employeeId" = :id AND shift.date >= :from AND shift.date <= :to',
          { id: user.employeeId, from: month + '-01', to: month + '-' + lastDay })
        .orderBy('shift.date', 'ASC').addOrderBy('shift.id', 'ASC').getMany(),
      this.ds.manager.createQueryBuilder(AttendanceRecord, 'record').leftJoinAndSelect('record.branch', 'branch')
        .where('record."employeeId" = :id AND record."workDate" BETWEEN :from AND :to',
          { id: user.employeeId, from: month + '-01', to: month + '-' + lastDay }).getMany(),
      this.ds.manager.existsBy(AttendancePin, { employeeId: user.employeeId! }),
    ]);
    const byShift = new Map(records.map((record) => [record.workShiftId, record]));
    return { effectiveDate, pinConfigured, rows: shifts.map((shift) => {
      const record = byShift.get(shift.id);
      const first = record?.ranges[0];
      const last = record?.ranges.at(-1);
      return { shiftId: shift.id, date: shift.date, branchId: record?.branchId ?? shift.branch?.id, branchName: record?.branch.name ?? shift.branch?.name,
        startTime: first ? shiftTime(first.start) : shift.startTime, endTime: last ? shiftTime(last.end) : shift.endTime,
        checkedInAt: record?.checkedInAt, checkedOutAt: record?.checkedOutAt, ...attendanceForShift(shift, record, effectiveDate, now) };
    }) };
  }

  async issueQr(user: AuthUser, checkout: boolean) {
    const employee = await this.ds.manager.findOneBy(Employee, { id: user.employeeId! });
    if (!employee?.branch || employee.branch.status !== 'ACTIVE' || employee.status === EmployeeStatus.INACTIVE) {
      throw new ForbiddenException('Nhân viên chưa thuộc chi nhánh đang hoạt động');
    }
    const claims: QrClaims = { employeeId: employee.id, branchId: employee.branch.id, checkout, date: vnDateString(new Date()) };
    const token = await this.jwt.signAsync(claims, { audience: QR_AUDIENCE, expiresIn: QR_LIFETIME_SECONDS });
    return { token, expiresIn: QR_LIFETIME_SECONDS };
  }

  private async verifyQr(token: string, checkout: boolean, date: string) {
    let claims: QrClaims;
    try {
      claims = await this.jwt.verifyAsync<QrClaims>(token, { audience: QR_AUDIENCE });
    } catch {
      throw new ForbiddenException('Mã QR không hợp lệ hoặc đã hết hạn');
    }
    if (!Number.isInteger(claims.employeeId) || !Number.isInteger(claims.branchId)
      || claims.checkout !== checkout || claims.date !== date) {
      throw new ForbiddenException('Mã QR không hợp lệ cho thao tác này');
    }
    return claims;
  }

  private async verifyPin(employeeCode: string, enteredPin: string, now: Date) {
    const code = employeeCode.trim().toUpperCase();
    for (const [key, entry] of this.failures) if (entry.expires <= now.getTime()) this.failures.delete(key);
    const attempt = this.failures.get(code);
    if ((attempt?.count ?? 0) >= 5) throw new ForbiddenException('Tạm khóa chấm công vì nhập sai PIN nhiều lần');
    const employee = await this.ds.manager.findOneBy(Employee, { code });
    const pin = employee && await this.ds.manager.createQueryBuilder(AttendancePin, 'pin')
      .addSelect('pin.pinHash').where('pin.employeeId = :id', { id: employee.id }).getOne();
    if (!employee || !pin || !await bcrypt.compare(enteredPin, pin.pinHash)) {
      if (this.failures.size >= 3000 && !attempt) this.failures.delete(this.failures.keys().next().value!);
      this.failures.set(code, { count: (attempt?.count ?? 0) + 1, expires: attempt?.expires ?? now.getTime() + 300_000 });
      throw new ForbiddenException('Mã nhân viên hoặc PIN không hợp lệ');
    }
    this.failures.delete(code);
    return { employeeId: employee.id, pinHash: pin.pinHash };
  }

  async punch(dto: PunchDto, user: AuthUser, checkout: boolean) {
    const now = new Date();
    const date = vnDateString(now);
    if (dto.qrToken ? dto.employeeCode != null || dto.pin != null : !dto.employeeCode?.trim() || !dto.pin) {
      throw new BadRequestException('Dùng mã QR hoặc mã nhân viên và PIN');
    }
    const qr = dto.qrToken ? await this.verifyQr(dto.qrToken, checkout, date) : null;
    const pin = qr ? null : await this.verifyPin(dto.employeeCode!, dto.pin!, now);
    const employeeId = qr?.employeeId ?? pin!.employeeId;
    if (employeeId === user.employeeId && user.role !== Role.OWNER) {
      throw new ForbiddenException('Không thể tự chấm công cho chính mình tại quầy');
    }
    const effectiveDate = await this.effectiveDate();
    return this.ds.transaction(async (m) => {
      await m.query('SELECT id FROM employees WHERE id = $1 FOR UPDATE', [employeeId]);
      if (pin) {
        const credential = await m.createQueryBuilder(AttendancePin, 'pin').addSelect('pin.pinHash')
          .where('pin.employeeId = :id', { id: employeeId }).getOne();
        if (credential?.pinHash !== pin.pinHash) throw new ForbiddenException('Mã nhân viên hoặc PIN không hợp lệ');
      }
      const desk = await m.findOneBy(Employee, { id: user.employeeId! });
      const current = await m.findOneByOrFail(Employee, { id: employeeId });
      const branch = desk?.branch;
      if (!branch || branch.status !== 'ACTIVE') throw new ForbiddenException('Quầy chưa thuộc chi nhánh đang hoạt động');
      if (qr && (qr.branchId !== branch.id || qr.branchId !== current.branch?.id)) {
        throw new ForbiddenException('Mã QR không thuộc chi nhánh của quầy');
      }
      const account = await m.findOneBy(UserAccount, { employee: { id: employeeId } });
      if (!account?.active || account.mustChangePassword || !PAID.includes(account.role) || current.status === EmployeeStatus.INACTIVE) {
        throw new ForbiddenException('Tài khoản nhân viên không thể chấm công');
      }
      const open = await m.findOneBy(AttendanceRecord, { employeeId, checkedOutAt: IsNull() });
      if (!checkout && open && open.workDate !== date) throw new BadRequestException(`Chưa chấm ra ca ngày ${open.workDate}`);
      if (checkout && open && open.workDate !== date) throw new BadRequestException(`Ca ngày ${open.workDate} đã qua nửa đêm — cần chủ salon xác nhận điều chỉnh công`);
      if (!open && current.branch?.id !== branch.id) throw new ForbiddenException('Nhân viên không thuộc chi nhánh của quầy');
      if (open && open.branchId !== branch.id) throw new ForbiddenException('Ca đã mở ở chi nhánh khác');

      const shifts = open ? [await m.findOneByOrFail(WorkShift, { id: open.workShiftId })]
        : await m.findBy(WorkShift, { employee: { id: employeeId }, date, branch: { id: branch.id } });
      if (shifts.length !== 1) throw new BadRequestException('Không xác định được một ca làm việc tại quầy');
      const shift = shifts[0];
      await m.query('SELECT id FROM work_shifts WHERE id = $1 FOR UPDATE', [shift.id]);
      const existing = open ?? await m.findOneBy(AttendanceRecord, { workShiftId: shift.id });
      const planned = existing ?? null;
      if (checkout && !planned) throw new BadRequestException('Nhân viên chưa chấm vào ca');
      if (!checkout && planned?.checkedOutAt) throw new ConflictException('Ca này đã chấm ra, không thể chấm vào lại');
      if (!checkout && !planned) {
        const fresh = await m.findOneByOrFail(WorkShift, { id: shift.id });
        const ranges = fresh.workRanges();
        const elapsedMin = Math.floor((now.getTime() - vnDateTime(date, '00:00').getTime()) / 60000);
        if (fresh.branch?.id !== branch.id || fresh.status !== ShiftStatus.SCHEDULED || !ranges.length
          || elapsedMin >= ranges.at(-1)!.end) {
          throw new BadRequestException('Ca không còn nhận chấm vào');
        }
        const saved = await m.save(m.create(AttendanceRecord, { workShiftId: shift.id, employeeId: current.id,
          branchId: branch.id, workDate: date, ranges, checkedInAt: now, checkedOutAt: null }));
        await this.audit.log(user, 'ATTENDANCE_IN', 'AttendanceRecord', saved.id, `Chấm vào ${current.code} tại ${branch.code}`, null, null, m);
        return { ...saved, ...attendanceForShift(fresh, saved, effectiveDate, now) };
      }
      const record = planned!;
      if (checkout && !record.checkedOutAt) {
        record.checkedOutAt = new Date(Math.max(now.getTime(), record.checkedInAt.getTime()));
        await m.save(record);
        await this.audit.log(user, 'ATTENDANCE_OUT', 'AttendanceRecord', record.id, `Chấm ra ${current.code} tại ${branch.code}`, null, null, m);
      }
      return { ...record, ...attendanceForShift(shift, record, effectiveDate, now) };
    });
  }
}

@Controller('attendance')
export class AttendanceController {
  constructor(private readonly service: AttendanceService) {}

  @Roles(...PAID) @RateLimit(10, 60) @Put('mine/pin')
  setPin(@Body() dto: SetPinDto, @CurrentUser() user: AuthUser) { return this.service.setPin(dto, user); }

  @Roles(...PAID) @Get('mine')
  mine(@CurrentUser() user: AuthUser, @Query('month') month?: string) { return this.service.mine(user, month); }

  @Roles(...PAID) @RateLimit(30, 60) @Post('mine/qr')
  issueQr(@Body() dto: QrDto, @CurrentUser() user: AuthUser) { return this.service.issueQr(user, dto.checkout); }

  @Roles(...DESK) @RateLimit(60, 60) @Post('clock-in')
  clockIn(@Body() dto: PunchDto, @CurrentUser() user: AuthUser) { return this.service.punch(dto, user, false); }

  @Roles(...DESK) @RateLimit(60, 60) @Post('clock-out')
  clockOut(@Body() dto: PunchDto, @CurrentUser() user: AuthUser) { return this.service.punch(dto, user, true); }
}
