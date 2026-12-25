import { BadRequestException, Body, Controller, ForbiddenException, Get, Module, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayNotEmpty, IsArray, IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Appointment, AppointmentItem, ClosedDay, WalkInQueueEntry } from './appointment.entities';
import { AppointmentsService } from './appointments.service';
import { AuthUser, BranchOf, CurrentUser, Public, Roles } from '../common/auth.decorators';
import { branchScope } from '../common/branch-scope';
import { Role } from '../common/enums';
import { isValidVnDate, VN_DATE_RE, vnDateString } from '../common/time';
import { PHONE_MSG, PHONE_RE } from '../common/validation';
import { RateLimit } from '../common/rate-limit';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class ContactDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty() @MaxLength(120) fullName: string;
  @Matches(PHONE_RE, { message: PHONE_MSG }) phone: string;
}

export class BookingDto {
  @Matches(VN_DATE_RE, { message: '$property phải đúng định dạng YYYY-MM-DD' }) date: string;
  @Matches(TIME, { message: '$property không đúng định dạng' }) time: string;
  @IsArray({ message: '$property phải là danh sách' }) @ArrayNotEmpty({ message: '$property không được là danh sách rỗng' }) @IsInt({ each: true, message: 'Mỗi phần tử của $property phải là số nguyên' }) serviceIds: number[];
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) stylistId?: number | null;
  /** Chi nhánh muốn đặt; bỏ trống = chi nhánh mặc định. */
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) branchId?: number | null;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) @MaxLength(1000) note?: string;
  @IsOptional() @ValidateNested({ message: '$property chứa dữ liệu lồng không hợp lệ' }) @Type(() => ContactDto) customer?: ContactDto;
}

export class RescheduleDto {
  @Matches(VN_DATE_RE, { message: '$property phải đúng định dạng YYYY-MM-DD' }) date: string;
  @Matches(TIME, { message: '$property không đúng định dạng' }) time: string;
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) stylistId?: number | null;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) @MaxLength(500) reason?: string;
}

export class CheckInDto {
  /** Khách muốn đổi stylist khi tới */
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) stylistId?: number | null;
}

export class CancelDto {
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) reason?: string;
  /** Lễ tân quyết định hoàn/không hoàn cọc; bỏ trống thì theo mốc khóa BR-18. */
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) refundDeposit?: boolean;
}

export class OverrunDto {
  @IsInt({ message: '$property phải là số nguyên' }) @Min(5, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) @Max(240, { message: '$property phải nhỏ hơn hoặc bằng $constraint1' }) minutes: number;
  /** false = chỉ xem lịch bị ảnh hưởng, chưa ghi. */
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) apply?: boolean;
}

export class QueueDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: '$property không được để trống' }) @MaxLength(120) name: string;
  @IsOptional() @Matches(PHONE_RE, { message: PHONE_MSG }) phone?: string;
  @IsArray({ message: '$property phải là danh sách' }) @ArrayNotEmpty({ message: '$property không được là danh sách rỗng' }) @IsInt({ each: true, message: 'Mỗi phần tử của $property phải là số nguyên' }) serviceIds: number[];
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) stylistId?: number | null;
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) branchId?: number | null;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) @MaxLength(500) note?: string;
}

export class WalkInDto {
  @IsArray({ message: '$property phải là danh sách' }) @ArrayNotEmpty({ message: '$property không được là danh sách rỗng' }) @IsInt({ each: true, message: 'Mỗi phần tử của $property phải là số nguyên' }) serviceIds: number[];
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) stylistId?: number | null;
  @IsOptional() @IsInt({ message: '$property phải là số nguyên' }) branchId?: number | null;
  @IsOptional() @ValidateNested({ message: '$property chứa dữ liệu không hợp lệ' }) @Type(() => ContactDto) customer?: ContactDto;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) @MaxLength(120) walkInName?: string;
}

const STAFF_DESK = [Role.OWNER, Role.RECEPTIONIST];

@ApiTags('appointments')
@Controller('appointments')
@BranchOf('appointments')
export class AppointmentsController {
  constructor(private readonly svc: AppointmentsService) {}

  /** GET /appointments/availability?date=2026-10-22&serviceIds=1,3&branchId=1&stylistId=2 */
  @Public() @Get('availability')
  availability(
    @CurrentUser() user: AuthUser | null,
    @Query('date') date: string,
    @Query('serviceIds') serviceIds: string,
    @Query('branchId') branchId?: string,
    @Query('stylistId') stylistId?: string,
    @Query('excludeAppointmentId') exclude?: string,
  ) {
    if (!isValidVnDate(date)) throw new BadRequestException('Ngày không hợp lệ (YYYY-MM-DD)');
    const ids = (serviceIds ?? '').split(',').filter(Boolean).map(Number);
    if (ids.some((n) => !Number.isInteger(n) || n <= 0)) throw new BadRequestException('serviceIds không hợp lệ');
    const parseOpt = (v: string | undefined, label: string) => {
      if (!v) return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n <= 0) throw new BadRequestException(`${label} không hợp lệ`);
      return n;
    };
    const isStaff = !!user && user.role !== Role.CUSTOMER;
    return this.svc.availability(
      { date, serviceIds: ids, stylistId: parseOpt(stylistId, 'stylistId'), branchId: parseOpt(branchId, 'branchId') },
      isStaff ? parseOpt(exclude, 'excludeAppointmentId') ?? undefined : undefined,
    );
  }

  /** Đặt lịch: khách vãng lai (không đăng nhập), thành viên hoặc lễ tân. */
  @Public() @RateLimit(30, 600) @Post()
  create(@Body() dto: BookingDto, @CurrentUser() user: AuthUser | null) {
    if (!isValidVnDate(dto.date)) throw new BadRequestException('Ngày không hợp lệ (YYYY-MM-DD)');
    return this.svc.create({ ...dto, branchId: branchScope(user, dto.branchId) }, user);
  }

  @Roles(Role.CUSTOMER) @Get('mine')
  mine(@CurrentUser() u: AuthUser) {
    return this.svc.listForCustomer(u.customerId!);
  }

  @Roles(Role.STYLIST, Role.ASSISTANT) @Get('my-day')
  myDay(@CurrentUser() u: AuthUser, @Query('date') date?: string) {
    const d = date ?? vnDateString(new Date());
    if (!isValidVnDate(d)) throw new BadRequestException('Ngày không hợp lệ (YYYY-MM-DD)');
    return this.svc.listForEmployee(u.employeeId!, d);
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST, Role.STYLIST, Role.ASSISTANT) @Get()
  list(@CurrentUser() u: AuthUser, @Query('date') date?: string, @Query('branchId') branchId?: string) {
    const d = date ?? vnDateString(new Date());
    if (!isValidVnDate(d)) throw new BadRequestException('Ngày không hợp lệ (YYYY-MM-DD)');
    // Thợ chỉ thấy lịch của chính mình (SRS §22).
    return u.role === Role.STYLIST || u.role === Role.ASSISTANT
      ? this.svc.listForEmployee(u.employeeId!, d)
      : this.svc.listByDate(d, branchScope(u, branchId));
  }

  @Roles(...STAFF_DESK, Role.CUSTOMER) @Get(':id')
  async get(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    const a = await this.svc.reload(id);
    if (u.role === Role.CUSTOMER && a.customer.id !== u.customerId) throw new ForbiddenException('Không phải lịch của bạn');
    return a;
  }

  @Roles(...STAFF_DESK) @Post(':id/confirm')
  confirm(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    return this.svc.confirm(id, u);
  }

  @Roles(...STAFF_DESK) @Post(':id/deposit-paid')
  depositPaid(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    return this.svc.markDepositPaid(id, u);
  }

  @Roles(...STAFF_DESK, Role.CUSTOMER) @Post(':id/cancel')
  cancel(@Param('id', ParseIntPipe) id: number, @Body() dto: CancelDto, @CurrentUser() u: AuthUser) {
    return this.svc.cancel(id, dto.reason, u, dto.refundDeposit);
  }

  @Roles(...STAFF_DESK, Role.CUSTOMER) @Post(':id/reschedule')
  reschedule(@Param('id', ParseIntPipe) id: number, @Body() dto: RescheduleDto, @CurrentUser() u: AuthUser) {
    return this.svc.reschedule(id, dto, u);
  }

  @Roles(...STAFF_DESK) @Post(':id/late')
  late(@Param('id', ParseIntPipe) id: number) {
    return this.svc.markLate(id);
  }

  @Roles(...STAFF_DESK) @Post(':id/no-show')
  noShow(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    return this.svc.noShow(id, u);
  }

  @Roles(...STAFF_DESK) @Post(':id/check-in')
  checkIn(@Param('id', ParseIntPipe) id: number, @Body() dto: CheckInDto, @CurrentUser() u: AuthUser) {
    return this.svc.checkIn(id, u, dto.stylistId);
  }

  /** Ca đang phục vụ kéo dài: xem/ghi giờ kết thúc mới và lịch kế tiếp bị ảnh hưởng. */
  @Roles(...STAFF_DESK, Role.STYLIST) @Post(':id/overrun')
  overrun(@Param('id', ParseIntPipe) id: number, @Body() dto: OverrunDto, @CurrentUser() u: AuthUser) {
    return this.svc.overrun(id, dto.minutes, dto.apply !== false, u);
  }

  @Roles(...STAFF_DESK) @Get(':id/stylist-options')
  stylistOptions(@Param('id', ParseIntPipe) id: number) {
    return this.svc.stylistOptions(id);
  }
}

@ApiTags('appointments')
@Controller('walk-ins')
export class WalkInController {
  constructor(private readonly svc: AppointmentsService) {}

  @Roles(...STAFF_DESK) @Post()
  create(@Body() dto: WalkInDto, @CurrentUser() u: AuthUser) {
    return this.svc.walkIn({ ...dto, branchId: branchScope(u, dto.branchId) }, u);
  }
}

import { WalkInQueueService } from './walk-in-queue.service';

@ApiTags('appointments')
@Controller('walk-in-queue')
@BranchOf('walk_in_queue')
export class WalkInQueueController {
  constructor(private readonly queue: WalkInQueueService) {}

  @Roles(...STAFF_DESK) @Get()
  list(@CurrentUser() u: AuthUser, @Query('branchId') branchId?: string) {
    return this.queue.list(branchScope(u, branchId));
  }

  @Roles(...STAFF_DESK) @Post()
  add(@Body() dto: QueueDto, @CurrentUser() u: AuthUser) {
    return this.queue.add({ ...dto, branchId: branchScope(u, dto.branchId) }, u);
  }

  @Roles(...STAFF_DESK) @Post(':id/call')
  call(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    return this.queue.call(id, u);
  }

  @Roles(...STAFF_DESK) @Post(':id/cancel')
  cancel(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    return this.queue.cancel(id, u);
  }
}

import { ConfigService } from '@nestjs/config';
import { BusinessRulesConfig } from '../common/business-rules.config';
import { ReminderMailer } from './mailer';
import { EmailNotificationChannel, NOTIFICATION_CHANNELS, WebhookNotificationChannel } from './notification-channel';
import { ReminderJobService } from './reminder.service';
import { RetentionModule } from '../operations/retention.module';

@Module({
  imports: [TypeOrmModule.forFeature([Appointment, AppointmentItem, WalkInQueueEntry, ClosedDay]), RetentionModule],
  controllers: [AppointmentsController, WalkInController, WalkInQueueController],
  providers: [
    {
      provide: NOTIFICATION_CHANNELS,
      inject: [ConfigService, BusinessRulesConfig],
      useFactory: (config: ConfigService, rules: BusinessRulesConfig) => [
        new EmailNotificationChannel(ReminderMailer.fromEnv((key) => config.get(key))),
        new WebhookNotificationChannel(rules.reminderWebhookUrl, rules.reminderWebhookToken),
      ],
    },
    ReminderJobService,
    AppointmentsService,
    WalkInQueueService,
  ],
  exports: [AppointmentsService, ReminderJobService, WalkInQueueService],
})
export class AppointmentsModule {}
