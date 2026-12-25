import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ApiTags } from '@nestjs/swagger';
import { InjectDataSource } from '@nestjs/typeorm';
import { IsBoolean, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { randomBytes } from 'crypto';
import { DataSource, IsNull } from 'typeorm';
import { AuthUser, CurrentUser, Roles } from '../common/auth.decorators';
import { branchScope } from '../common/branch-scope';
import { EmployeeStatus, Role, ShiftStatus } from '../common/enums';
import { RateLimit } from '../common/rate-limit';
import { AuditService } from '../common/shared.services';
import { vnDateString, vnDateTime } from '../common/time';
import { Employee, WorkShift } from '../employees/employee.entities';
import { AttendancePolicy, AttendanceRecord } from '../payroll/attendance.entities';
import { attendanceForShift } from '../payroll/attendance-calculation';

const DESK_QR_AUDIENCE = 'salon-desk-qr';
const DESK_QR_TTL_SECONDS = 30;
const PAID_STAFF = [Role.RECEPTIONIST, Role.BRANCH_MANAGER, Role.STYLIST, Role.ASSISTANT];

type DeskQrClaims = {
  kind: 'DESK_QR';
  branchId: number;
  date: string;
  nonce: string;
};

export type TabletMode = 'home' | 'pay' | 'checkin' | 'menu' | 'message';

export interface TabletState {
  branchId: number | null;
  mode: TabletMode;
  invoiceId: number | null;
  theme: 'dark' | 'light';
  showQueue: boolean;
  messageTitle: string;
  messageBody: string;
  updatedAt: string;
  updatedBy: string | null;
}

export class UpdateTabletStateDto {
  @IsOptional()
  @IsInt()
  branchId?: number | null;

  @IsOptional()
  @IsIn(['home', 'pay', 'checkin', 'menu', 'message'])
  mode?: TabletMode;

  @IsOptional()
  @IsInt()
  invoiceId?: number | null;

  @IsOptional()
  @IsIn(['dark', 'light'])
  theme?: 'dark' | 'light';

  @IsOptional()
  @IsBoolean()
  showQueue?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  messageTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  messageBody?: string;
}

export class ScanDeskQrDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1024)
  token: string;
}

@Injectable()
export class TabletService {
  private readonly states = new Map<string, TabletState>();
  private readonly usedNonces = new Map<string, number>();

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
  ) {}

  private key(branchId: number | null): string {
    return branchId ? `b:${branchId}` : 'all';
  }

  get(branchId: number | null): TabletState {
    const fallback: TabletState = {
      branchId,
      mode: 'home',
      invoiceId: null,
      theme: 'dark',
      showQueue: true,
      messageTitle: '',
      messageBody: '',
      updatedAt: new Date(0).toISOString(),
      updatedBy: null,
    };
    const exact = this.states.get(this.key(branchId));
    const global = branchId !== null ? this.states.get('all') : undefined;
    if (exact && global) {
      return global.updatedAt > exact.updatedAt ? { ...global, branchId } : exact;
    }
    if (exact) return exact;
    if (global) return { ...global, branchId };
    return fallback;
  }

  update(branchId: number | null, dto: UpdateTabletStateDto, user: AuthUser): TabletState {
    const prev = this.get(branchId);
    const next: TabletState = {
      ...prev,
      branchId,
      mode: dto.mode ?? prev.mode,
      invoiceId: dto.invoiceId !== undefined ? dto.invoiceId : prev.invoiceId,
      theme: dto.theme ?? prev.theme,
      showQueue: dto.showQueue ?? prev.showQueue,
      messageTitle: dto.messageTitle !== undefined ? dto.messageTitle.trim() : prev.messageTitle,
      messageBody: dto.messageBody !== undefined ? dto.messageBody.trim() : prev.messageBody,
      updatedAt: new Date().toISOString(),
      updatedBy: user.role === Role.OWNER ? 'Chủ salon' : 'Lễ tân',
    };
    this.states.set(this.key(branchId), next);
    return next;
  }

  /** Phát mã QR chấm công dùng chung cho cả chi nhánh, tự hết hạn sau 30s (chống chụp ảnh gửi người ở nhà). */
  async issueDeskQr(branchId: number | null, user: AuthUser) {
    let targetBranchId = branchId;
    if (!targetBranchId && user.employeeId) {
      const emp = await this.ds.manager.findOneBy(Employee, { id: user.employeeId });
      targetBranchId = emp?.branch?.id ?? null;
    }
    if (!targetBranchId) {
      const rows: { id: number }[] = await this.ds.query(`SELECT id FROM branches WHERE status = 'ACTIVE' ORDER BY id LIMIT 1`);
      targetBranchId = rows[0]?.id ?? null;
    }
    if (!targetBranchId) {
      throw new ForbiddenException('Không tìm thấy chi nhánh đang hoạt động');
    }
    const now = new Date();
    const claims: DeskQrClaims = {
      kind: 'DESK_QR',
      branchId: targetBranchId,
      date: vnDateString(now),
      nonce: randomBytes(9).toString('base64url'),
    };
    const token = await this.jwt.signAsync(claims, {
      audience: DESK_QR_AUDIENCE,
      expiresIn: DESK_QR_TTL_SECONDS,
    });
    return {
      token,
      branchId: targetBranchId,
      expiresIn: DESK_QR_TTL_SECONDS,
      expiresAt: new Date(now.getTime() + DESK_QR_TTL_SECONDS * 1000).toISOString(),
    };
  }

  /** Nhân viên quét mã QR động trên Tablet tại quầy bằng điện thoại của mình (tự nhận vào ca / ra ca). */
  async scanDeskQr(dto: ScanDeskQrDto, user: AuthUser) {
    if (!user.employeeId) {
      throw new ForbiddenException('Tài khoản này chưa gắn hồ sơ nhân viên');
    }
    const now = new Date();
    const date = vnDateString(now);

    let claims: DeskQrClaims;
    try {
      claims = await this.jwt.verifyAsync<DeskQrClaims>(dto.token, { audience: DESK_QR_AUDIENCE });
    } catch {
      throw new ForbiddenException('Mã QR đã hết hạn (quá 30 giây) hoặc không hợp lệ. Vui lòng quét lại mã mới trên màn hình quầy.');
    }

    if (claims.kind !== 'DESK_QR' || !Number.isInteger(claims.branchId) || claims.date !== date || !claims.nonce) {
      throw new ForbiddenException('Mã QR không hợp lệ cho ngày hôm nay');
    }

    // Dọn nonce đã hết hạn & chống quét lại cùng 1 ảnh chụp
    const nowMs = now.getTime();
    for (const [k, exp] of this.usedNonces) {
      if (exp <= nowMs) this.usedNonces.delete(k);
    }
    const replayKey = `${claims.nonce}:${user.employeeId}`;
    if (this.usedNonces.has(replayKey)) {
      throw new ConflictException('Mã QR này đã được bạn sử dụng. Vui lòng chờ mã mới trên Tablet.');
    }

    const effectiveDate = (await this.ds.manager.findOneByOrFail(AttendancePolicy, { id: 1 })).effectiveDate;

    const result = await this.ds.transaction(async (m) => {
      await m.query('SELECT id FROM employees WHERE id = $1 FOR UPDATE', [user.employeeId]);
      const emp = await m.findOneByOrFail(Employee, { id: user.employeeId! });
      if (emp.status === EmployeeStatus.INACTIVE) {
        throw new ForbiddenException('Nhân viên đang ngừng hoạt động');
      }
      if (emp.branch?.id !== claims.branchId) {
        throw new ForbiddenException('Mã QR này thuộc chi nhánh khác với chi nhánh làm việc của bạn');
      }

      const open = await m.findOneBy(AttendanceRecord, { employeeId: emp.id, checkedOutAt: IsNull() });
      if (open && open.workDate !== date) {
        throw new BadRequestException(`Bạn chưa chấm ra ca ngày ${open.workDate}`);
      }

      const shift = open
        ? await m.findOneByOrFail(WorkShift, { id: open.workShiftId })
        : await m.findOneBy(WorkShift, { employee: { id: emp.id }, date, branch: { id: claims.branchId } });
      if (!shift) {
        throw new BadRequestException('Hôm nay bạn chưa có ca làm việc tại chi nhánh này');
      }

      await m.query('SELECT id FROM work_shifts WHERE id = $1 FOR UPDATE', [shift.id]);
      const existing = open ?? await m.findOneBy(AttendanceRecord, { workShiftId: shift.id });

      if (existing?.checkedOutAt) {
        throw new ConflictException('Ca làm việc hôm nay đã chấm công vào & ra đầy đủ.');
      }

      if (!existing) {
        const ranges = shift.workRanges();
        const elapsedMin = Math.floor((now.getTime() - vnDateTime(date, '00:00').getTime()) / 60000);
        if (shift.status !== ShiftStatus.SCHEDULED || !ranges.length || elapsedMin >= ranges.at(-1)!.end) {
          throw new BadRequestException('Ca hôm nay không còn nhận chấm vào');
        }
        const saved = await m.save(
          m.create(AttendanceRecord, {
            workShiftId: shift.id,
            employeeId: emp.id,
            branchId: claims.branchId,
            workDate: date,
            ranges,
            checkedInAt: now,
            checkedOutAt: null,
          }),
        );
        await this.audit.log(
          user,
          'ATTENDANCE_IN',
          'AttendanceRecord',
          saved.id,
          `Quét QR quầy vào ca (${emp.code}, nonce=${claims.nonce.slice(0, 6)})`,
          null,
          null,
          m,
        );
        return {
          action: 'in' as const,
          employeeName: emp.fullName,
          employeeCode: emp.code,
          checkedInAt: saved.checkedInAt,
          checkedOutAt: null,
          ...attendanceForShift(shift, saved, effectiveDate, now),
        };
      }

      existing.checkedOutAt = new Date(Math.max(now.getTime(), existing.checkedInAt.getTime()));
      await m.save(existing);
      await this.audit.log(
        user,
        'ATTENDANCE_OUT',
        'AttendanceRecord',
        existing.id,
        `Quét QR quầy ra ca (${emp.code}, nonce=${claims.nonce.slice(0, 6)})`,
        null,
        null,
        m,
      );
      return {
        action: 'out' as const,
        employeeName: emp.fullName,
        employeeCode: emp.code,
        checkedInAt: existing.checkedInAt,
        checkedOutAt: existing.checkedOutAt,
        ...attendanceForShift(shift, existing, effectiveDate, now),
      };
    });

    this.usedNonces.set(replayKey, nowMs + DESK_QR_TTL_SECONDS * 2000);
    return result;
  }
}

@ApiTags('tablet')
@Controller('tablet')
export class TabletController {
  constructor(private readonly svc: TabletService) {}

  @Roles(Role.OWNER, Role.RECEPTIONIST)
  @Get('state')
  get(@CurrentUser() u: AuthUser, @Query('branchId') branchId?: string) {
    return this.svc.get(branchScope(u, branchId));
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST)
  @Patch('state')
  update(@CurrentUser() u: AuthUser, @Body() dto: UpdateTabletStateDto) {
    return this.svc.update(branchScope(u, dto.branchId ?? undefined), dto, u);
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST)
  @RateLimit(120, 60)
  @Get('attendance-qr')
  attendanceQr(@CurrentUser() u: AuthUser, @Query('branchId') branchId?: string) {
    return this.svc.issueDeskQr(branchScope(u, branchId), u);
  }

  @Roles(...PAID_STAFF)
  @RateLimit(30, 60)
  @Post('attendance-qr/scan')
  scanAttendanceQr(@CurrentUser() u: AuthUser, @Body() dto: ScanDeskQrDto) {
    return this.svc.scanDeskQr(dto, u);
  }
}

@Module({
  controllers: [TabletController],
  providers: [TabletService],
})
export class TabletModule {}
