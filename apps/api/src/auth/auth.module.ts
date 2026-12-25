import { BadRequestException, Body, ConflictException, Controller, HttpStatus, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Patch, Post, Query, UnauthorizedException } from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import * as bcrypt from 'bcryptjs';
import { randomBytes, randomInt } from 'crypto';
import { DataSource, In, IsNull, Not, Repository } from 'typeorm';
import { PasswordResetRequest, UserAccount } from './user-account.entity';
import { Customer } from '../customers/customer.entity';
import { Employee } from '../employees/employee.entities';
import { AllowPasswordChange, AuthUser, CurrentUser, Public, Roles } from '../common/auth.decorators';
import { RateLimit } from '../common/rate-limit';
import { forgetAccount } from '../common/auth.guard';
import { OtpStore } from './otp';
import { GoogleVerifier } from './google';
import { isValidVnDate } from '../common/time';
import { PASSWORD_MSG, PASSWORD_RULE, PHONE_MSG, PHONE_RE } from '../common/validation';
import { EmployeePosition, EmployeeStatus, PasswordResetStatus, Role } from '../common/enums';
import { PhoneNumber } from '../common/value-objects';
import { AuditService, CodeService } from '../common/shared.services';
import { BusinessRuleError } from '../common/business.error';


export class LoginDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: 'Nhập tài khoản' }) username: string;
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: 'Nhập mật khẩu' }) @MaxLength(128, { message: '$property không được vượt quá $constraint1 ký tự' }) password: string;
}

export class RegisterDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: 'Nhập họ tên' }) @MaxLength(120, { message: '$property không được vượt quá $constraint1 ký tự' }) fullName: string;
  @Matches(PHONE_RE, { message: PHONE_MSG }) phone: string;
  @Matches(PASSWORD_RULE, { message: PASSWORD_MSG }) password: string;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) birthDate?: string;
  /** Mã xác minh chủ SĐT: lần gửi đầu bỏ trống, API gửi mã và trả rule OTP_REQUIRED. */
  @IsOptional() @Matches(/^\d{6}$/, { message: 'Mã OTP gồm 6 chữ số' }) otp?: string;
}

export class GoogleLoginDto {
  /** ID token từ Google Identity Services */
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: 'Thiếu thông tin đăng nhập Google' }) credential: string;
  /** Bắt buộc ở lần đầu (API trả rule GOOGLE_PHONE_REQUIRED) */
  @IsOptional() @Matches(PHONE_RE, { message: PHONE_MSG }) phone?: string;
  @IsOptional() @Matches(/^\d{6}$/, { message: 'Mã OTP gồm 6 chữ số' }) otp?: string;
}

export class GoogleLinkDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: 'Thiếu thông tin đăng nhập Google' }) credential: string;
}

export class ChangePasswordDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: 'Nhập mật khẩu hiện tại' }) @MaxLength(128, { message: '$property không được vượt quá $constraint1 ký tự' }) oldPassword: string;
  @Matches(PASSWORD_RULE, { message: PASSWORD_MSG }) newPassword: string;
}

export class ForgotPasswordDto {
  @Matches(PHONE_RE, { message: PHONE_MSG }) phone: string;
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: 'Nhập họ tên' }) fullName: string;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) @MaxLength(500, { message: '$property không được vượt quá $constraint1 ký tự' }) note?: string;
}

export class CreateAccountDto {
  @IsInt({ message: '$property phải là số nguyên' }) employeeId: number;
  /** Mặc định = mã nhân viên */
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) @Matches(/^[A-Za-z0-9._-]{3,40}$/, { message: 'Tên đăng nhập 3–40 ký tự, không dấu, không khoảng trắng' }) username?: string;
  /** Bỏ trống để hệ thống tạo mật khẩu tạm */
  @IsOptional() @Matches(PASSWORD_RULE, { message: PASSWORD_MSG }) password?: string;
}

export class UpdateAccountDto {
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) active?: boolean;
}

export class ResetPasswordDto {
  /** Bỏ trống để hệ thống tạo mật khẩu tạm */
  @IsOptional() @Matches(PASSWORD_RULE, { message: PASSWORD_MSG }) newPassword?: string;
}

export class HandleResetRequestDto {
  @IsIn([PasswordResetStatus.DONE, PasswordResetStatus.REJECTED], { message: '$property phải là một trong các giá trị cho phép' })
  status: PasswordResetStatus.DONE | PasswordResetStatus.REJECTED;
}

const POSITION_ROLE: Record<EmployeePosition, Role> = {
  [EmployeePosition.OWNER]: Role.OWNER,
  [EmployeePosition.DEV]: Role.DEV,
  [EmployeePosition.BRANCH_MANAGER]: Role.BRANCH_MANAGER,
  [EmployeePosition.RECEPTIONIST]: Role.RECEPTIONIST,
  [EmployeePosition.STYLIST]: Role.STYLIST,
  [EmployeePosition.ASSISTANT]: Role.ASSISTANT,
};

/** Mật khẩu tạm dễ đọc qua điện thoại: 4 chữ + 4 số, bỏ các ký tự dễ nhầm. */
export function tempPassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyz';
  let s = '';
  for (let i = 0; i < 4; i++) s += letters[randomInt(letters.length)];
  for (let i = 0; i < 4; i++) s += String(randomInt(2, 10));
  return s;
}

@Injectable()
export class AuthService {
  private readonly otp = new OtpStore();
  private readonly google = new GoogleVerifier();

  constructor(
    @InjectRepository(UserAccount) private readonly accounts: Repository<UserAccount>,
    @InjectRepository(PasswordResetRequest) private readonly resets: Repository<PasswordResetRequest>,
    private readonly jwt: JwtService,
    private readonly ds: DataSource,
    private readonly codes: CodeService,
    private readonly audit: AuditService,
  ) {}

  static hash(password: string): Promise<string> {
    return bcrypt.hash(password, 10);
  }

  toAuthUser(acc: UserAccount): AuthUser & { username: string; mustChangePassword: boolean; googleLinked: boolean } {
    return {
      accountId: acc.id,
      role: acc.role,
      employeeId: acc.employee?.id ?? null,
      customerId: acc.customer?.id ?? null,
      branchId: acc.employee?.branch?.id ?? null,
      name: acc.employee?.fullName ?? acc.customer?.fullName ?? acc.username,
      username: acc.username,
      mustChangePassword: acc.mustChangePassword,
      googleLinked: !!acc.googleSub,
    };
  }

  private issue(acc: UserAccount) {
    const user = this.toAuthUser(acc);
    const { username, mustChangePassword, googleLinked, ...claims } = user;
    return { accessToken: this.jwt.sign({ ...claims, tokenVersion: acc.tokenVersion ?? 0 }), user };
  }

  private withHash(where: string, params: Record<string, unknown>) {
    return this.accounts.createQueryBuilder('a').addSelect('a.passwordHash')
      .leftJoinAndSelect('a.employee', 'e').leftJoinAndSelect('e.branch', 'b').leftJoinAndSelect('a.customer', 'c').where(where, params);
  }

  async login(dto: LoginDto) {
    const acc = await this.withHash('LOWER(a.username) = LOWER(:u)', { u: dto.username.trim() }).getOne();
    if (!acc || !(await bcrypt.compare(dto.password, acc.passwordHash))) {
      throw new UnauthorizedException('Sai tài khoản hoặc mật khẩu');
    }
    return this.finishLogin(acc);
  }

  private async finishLogin(acc: UserAccount) {
    if (!acc.active) throw new UnauthorizedException('Tài khoản đã bị khóa — liên hệ chủ salon');
    if (acc.employee && acc.employee.status === EmployeeStatus.INACTIVE) throw new UnauthorizedException('Nhân viên đã nghỉ việc, tài khoản không còn hiệu lực');
    acc.lastLoginAt = new Date();
    await this.accounts.update(acc.id, { lastLoginAt: acc.lastLoginAt });
    return this.issue(acc);
  }

  /** Lấy thông tin mới nhất từ CSDL (JWT có thể đã cũ sau khi đổi mật khẩu). */
  async me(user: AuthUser) {
    const acc = await this.accounts.findOne({ where: { id: user.accountId } });
    if (!acc || !acc.active) throw new UnauthorizedException('Phiên đăng nhập không còn hiệu lực');
    return this.toAuthUser(acc);
  }

  /**
   * Đăng nhập bằng Google. Lần đầu cần SĐT để gắn với hồ sơ khách và luôn phải nhập OTP gửi tới số đó:
   * SĐT chưa có tài khoản thì đăng ký mới (như `registerCustomer`), đã có tài khoản khách thì liên kết.
   */
  async googleLogin(dto: GoogleLoginDto) {
    const g = await this.google.verify(dto.credential);
    const linked = await this.accounts.findOne({ where: { googleSub: g.sub } });
    if (linked) return this.finishLogin(linked);
    if (!dto.phone) throw new BusinessRuleError('GOOGLE_PHONE_REQUIRED', 'Nhập số điện thoại để hoàn tất đăng nhập bằng Google', HttpStatus.CONFLICT);
    const existing = await this.accounts.findOne({ where: { username: dto.phone } });
    if (!existing) {
      const fullName = (g.name ?? dto.phone).slice(0, 120);
      return this.registerCustomer({ fullName, phone: dto.phone, password: randomBytes(24).toString('hex'), otp: dto.otp }, g);
    }
    if (existing.role !== Role.CUSTOMER || existing.googleSub) throw new ConflictException('Số điện thoại này không thể liên kết với tài khoản Google');
    if (!existing.active) throw new UnauthorizedException('Tài khoản đã bị khóa — liên hệ chủ salon');
    this.requireOtp(dto.phone, dto.otp);
    await this.accounts.update(existing.id, { googleSub: g.sub });
    return this.finishLogin(existing);
  }

  /** Khách đang đăng nhập liên kết (hoặc đổi) tài khoản Google để lần sau đăng nhập bằng Google. */
  async linkGoogle(user: AuthUser, dto: GoogleLinkDto) {
    const g = await this.google.verify(dto.credential);
    const owner = await this.accounts.findOne({ where: { googleSub: g.sub } });
    if (owner && owner.id !== user.accountId) throw new ConflictException('Tài khoản Google này đã liên kết với số điện thoại khác');
    await this.accounts.update(user.accountId, { googleSub: g.sub });
    return { googleLinked: true };
  }

  /** Đăng ký thành viên (mục 3.4): dùng lại hồ sơ khách nếu SĐT đã có. */
  async registerCustomer(dto: RegisterDto, google?: { sub: string; email: string | null }) {
    return this.ds.transaction(async (m) => {
      const fullName = dto.fullName.trim();
      if (!fullName) throw new BadRequestException('Nhập họ tên');
      if (dto.birthDate && !isValidVnDate(dto.birthDate)) throw new BadRequestException('Ngày sinh không hợp lệ (YYYY-MM-DD)');
      if (await m.findOne(UserAccount, { where: { username: dto.phone } })) {
        throw new ConflictException('Số điện thoại đã có tài khoản — hãy đăng nhập hoặc dùng "Quên mật khẩu"');
      }
      // Luôn xác minh chủ SĐT, kể cả số mới, để không ai đăng ký bằng số người khác rồi chiếm lịch sử sau này.
      this.requireOtp(dto.phone, dto.otp);
      let customer = await m.findOne(Customer, { where: { phone: dto.phone, isAnonymous: false } });
      customer ??= m.create(Customer, { code: await this.codes.next('KH', m), fullName, phone: dto.phone });
      customer.fullName = fullName;
      customer.email = customer.email ?? google?.email ?? null;
      customer.birthDate = dto.birthDate || customer.birthDate || null;
      customer.isMember = true;
      customer.memberSince = customer.memberSince ?? new Date();
      customer = await m.save(customer);
      const normalizedPhone = PhoneNumber.parse(dto.phone).toString();
      const draftAcc = m.create(UserAccount, { username: normalizedPhone, passwordHash: await AuthService.hash(dto.password), role: Role.CUSTOMER, customer, lastLoginAt: new Date(), googleSub: google?.sub ?? null });
      draftAcc.assertValidLink();
      const acc = await m.save(draftAcc);
      acc.customer = customer;
      acc.employee = null;
      return this.issue(acc);
    });
  }

  private requireOtp(phone: string, otp?: string) {
    if (!otp) {
      this.otp.send(phone);
      throw new BusinessRuleError('OTP_REQUIRED', 'Nhập mã OTP vừa gửi tới số điện thoại này để xác minh bạn là chủ số.', HttpStatus.CONFLICT);
    }
    const result = this.otp.verify(phone, otp);
    if (result === 'wrong') throw new BusinessRuleError('OTP_INVALID', 'Mã OTP không đúng');
    if (result === 'expired') {
      throw new BusinessRuleError('OTP_INVALID', 'Mã OTP đã hết hạn hoặc vượt số lần thử. Vui lòng gửi yêu cầu mã mới.');
    }
  }

  /** Lễ tân/chủ salon xác minh khách tại quầy rồi tạo tài khoản cho hồ sơ đã có. Trả mật khẩu tạm một lần. */
  async createCustomerAccount(customerId: number, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const customer = await m.findOne(Customer, { where: { id: customerId } });
      if (!customer) throw new NotFoundException('Không tìm thấy khách hàng');
      if (customer.isAnonymous || customer.anonymizedAt) throw new BusinessRuleError('IDENTITY', 'Hồ sơ này không thể tạo tài khoản');
      if (await m.findOne(UserAccount, { where: [{ customer: { id: customerId } }, { username: customer.phone }] })) {
        throw new ConflictException('Khách này đã có tài khoản');
      }
      const password = tempPassword();
      customer.isMember = true;
      customer.memberSince = customer.memberSince ?? new Date();
      await m.save(customer);
      const draftAcc = m.create(UserAccount, { username: customer.phone, passwordHash: await AuthService.hash(password), role: Role.CUSTOMER, customer, mustChangePassword: true });
      draftAcc.assertValidLink();
      const acc = await m.save(draftAcc);
      await this.audit.log(user, 'ACCOUNT_CREATE', 'UserAccount', acc.id, `Liên kết tài khoản "${customer.phone}" cho khách ${customer.code} ${customer.fullName}`, null, null, m);
      return { account: { id: acc.id, username: acc.username, role: acc.role }, temporaryPassword: password };
    });
  }

  async changePassword(user: AuthUser, dto: ChangePasswordDto) {
    const acc = await this.withHash('a.id = :id', { id: user.accountId }).getOneOrFail();
    if (!(await bcrypt.compare(dto.oldPassword, acc.passwordHash))) throw new UnauthorizedException('Mật khẩu hiện tại không đúng');
    if (dto.oldPassword === dto.newPassword) throw new ConflictException('Mật khẩu mới phải khác mật khẩu cũ');
    const nextVer = (acc.tokenVersion ?? 0) + 1;
    await this.accounts.update(acc.id, { passwordHash: await AuthService.hash(dto.newPassword), mustChangePassword: false, tokenVersion: nextVer });
    forgetAccount(acc.id);
    acc.mustChangePassword = false;
    acc.tokenVersion = nextVer;
    return this.issue(acc);
  }

  /** Khách quên mật khẩu: ghi nhận yêu cầu; luôn trả lời giống nhau để không lộ SĐT nào có tài khoản. */
  async forgotPassword(dto: ForgotPasswordDto) {
    const fullName = dto.fullName.trim();
    if (!fullName) throw new BadRequestException('Nhập họ tên');
    await this.ds.query(
      `INSERT INTO password_reset_requests (phone, "fullName", note, status)
       VALUES ($1, $2, $3, 'PENDING')
       ON CONFLICT (phone) WHERE status = 'PENDING' DO NOTHING`,
      [dto.phone, fullName, dto.note ?? null],
    );
    return { ok: true, message: 'Đã gửi yêu cầu. Lễ tân sẽ gọi lại số điện thoại này để xác minh và cấp mật khẩu tạm.' };
  }

  // ---------------------------------------------------------------- Quản lý tài khoản (chủ salon)

  async listStaffAccounts() {
    const employees = await this.ds.getRepository(Employee).find({ order: { position: 'ASC', code: 'ASC' } });
    const accs = await this.accounts.find({ where: { employee: { id: Not(IsNull()) } } });
    return employees.map((e) => {
      const a = accs.find((x) => x.employee?.id === e.id);
      return {
        employee: { id: e.id, code: e.code, fullName: e.fullName, position: e.position, level: e.level, status: e.status, phone: e.phone },
        account: a ? { id: a.id, username: a.username, role: a.role, active: a.active, mustChangePassword: a.mustChangePassword, lastLoginAt: a.lastLoginAt, createdAt: a.createdAt } : null,
      };
    });
  }

  /** Tạo tài khoản đăng nhập cho nhân viên đã có hồ sơ. Trả mật khẩu tạm một lần duy nhất. */
  async createStaffAccount(dto: CreateAccountDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const e = await m.findOneBy(Employee, { id: dto.employeeId });
      if (!e) throw new NotFoundException('Không tìm thấy nhân viên');
      if (e.status === EmployeeStatus.INACTIVE) throw new BusinessRuleError('ACCOUNT', 'Không tạo tài khoản cho nhân viên đã nghỉ việc');
      if (await m.findOne(UserAccount, { where: { employee: { id: e.id } } })) throw new ConflictException('Nhân viên này đã có tài khoản');
      const username = (dto.username ?? e.code).trim();
      if (await m.createQueryBuilder(UserAccount, 'a').where('LOWER(a.username) = LOWER(:u)', { u: username }).getOne()) {
        throw new ConflictException('Tên đăng nhập đã được dùng');
      }
      const password = dto.password ?? tempPassword();
      const draftAcc = m.create(UserAccount, {
        username, passwordHash: await AuthService.hash(password), role: POSITION_ROLE[e.position], employee: e, mustChangePassword: true,
      });
      draftAcc.assertValidLink();
      const acc = await m.save(draftAcc);
      await this.audit.log(user, 'ACCOUNT_CREATE', 'UserAccount', acc.id, `Tạo tài khoản "${username}" cho ${e.code} ${e.fullName}`, null, null, m);
      return { account: { id: acc.id, username, role: acc.role }, temporaryPassword: password };
    });
  }

  async updateAccount(id: number, dto: UpdateAccountDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      await m.query('SELECT id FROM user_accounts WHERE id = $1 FOR UPDATE', [id]);
      const acc = await m.findOne(UserAccount, { where: { id } });
      if (!acc) throw new NotFoundException('Không tìm thấy tài khoản');
      if (dto.active == null) return { id, active: acc.active };
      if (acc.id === user.accountId && dto.active === false) throw new ForbiddenException('Không thể tự khóa tài khoản của mình');
      acc.active = dto.active;
      const nextVer = dto.active === false ? (acc.tokenVersion ?? 0) + 1 : acc.tokenVersion ?? 0;
      await m.update(UserAccount, id, { active: acc.active, tokenVersion: nextVer });
      forgetAccount(id);
      await this.audit.log(user, acc.active ? 'ACCOUNT_UNLOCK' : 'ACCOUNT_LOCK', 'UserAccount', id, `${acc.active ? 'Mở khóa' : 'Khóa'} tài khoản "${acc.username}"`, null, null, m);
      return { id, active: acc.active };
    });
  }

  /**
   * Cấp lại mật khẩu. Chủ salon cấp cho mọi tài khoản; lễ tân chỉ cấp cho tài khoản khách.
   * Người dùng phải đổi mật khẩu ở lần đăng nhập kế tiếp.
   */
  async resetPassword(id: number, dto: ResetPasswordDto, user: AuthUser, tx?: import('typeorm').EntityManager) {
    const run = async (m: import('typeorm').EntityManager) => {
      await m.query('SELECT id FROM user_accounts WHERE id = $1 FOR UPDATE', [id]);
      const acc = await m.findOne(UserAccount, { where: { id } });
      if (!acc) throw new NotFoundException('Không tìm thấy tài khoản');
      if (!acc.active) throw new BusinessRuleError('ACCOUNT', 'Tài khoản đang bị khóa — mở khóa trước khi cấp lại mật khẩu');
      if (user.role !== Role.OWNER && user.role !== Role.DEV && acc.role !== Role.CUSTOMER) throw new ForbiddenException('Lễ tân chỉ cấp lại mật khẩu cho khách');
      const password = dto.newPassword ?? tempPassword();
      await m.update(UserAccount, id, { passwordHash: await AuthService.hash(password), mustChangePassword: true, tokenVersion: (acc.tokenVersion ?? 0) + 1 });
      forgetAccount(id);
      await this.audit.log(user, 'PASSWORD_RESET', 'UserAccount', id, `Cấp lại mật khẩu cho "${acc.username}"`, null, null, m);
      return { username: acc.username, temporaryPassword: password };
    };
    return tx ? run(tx) : this.ds.transaction(run);
  }

  // ---------------------------------------------------------------- Yêu cầu cấp lại mật khẩu khách (lễ tân)

  async listResetRequests(status?: string) {
    const validStatus = status && Object.values(PasswordResetStatus).includes(status as PasswordResetStatus)
      ? (status as PasswordResetStatus)
      : undefined;
    const list = await this.resets.find({ where: validStatus ? { status: validStatus } : {}, order: { createdAt: 'DESC' }, take: 100 });
    const accs = list.length ? await this.accounts.find({ where: { username: In(list.map((r) => r.phone)), role: Role.CUSTOMER } }) : [];
    return list.map((r) => {
      const a = accs.find((x) => x.username === r.phone);
      return { ...r, account: a ? { id: a.id, username: a.username, active: a.active, customerName: a.customer?.fullName ?? null } : null };
    });
  }

  async handleResetRequest(id: number, dto: HandleResetRequestDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const r = await m.findOne(PasswordResetRequest, { where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!r) throw new NotFoundException('Không tìm thấy yêu cầu');
      if (r.status !== PasswordResetStatus.PENDING) throw new ConflictException('Yêu cầu đã được xử lý');
      let result: { username: string; temporaryPassword: string } | null = null;
      if (dto.status === PasswordResetStatus.DONE) {
        const acc = await m.findOne(UserAccount, { where: { username: r.phone, role: Role.CUSTOMER } });
        if (!acc) throw new NotFoundException('Số điện thoại này chưa có tài khoản thành viên');
        result = await this.resetPassword(acc.id, {}, user, m);
      }
      r.status = dto.status;
      r.handledBy = user.name;
      r.handledAt = new Date();
      await m.save(r);
      return { request: r, ...(result ?? {}) };
    });
  }
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public() @RateLimit(20, 60) @Post('login')
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Public() @RateLimit(20, 60) @Post('google')
  google(@Body() dto: GoogleLoginDto) {
    return this.auth.googleLogin(dto);
  }

  @Roles(Role.CUSTOMER) @Post('google/link')
  linkGoogle(@CurrentUser() user: AuthUser, @Body() dto: GoogleLinkDto) {
    return this.auth.linkGoogle(user, dto);
  }

  @Public() @RateLimit(10, 600) @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.auth.registerCustomer(dto);
  }

  @Public() @RateLimit(5, 600) @Post('forgot-password')
  forgot(@Body() dto: ForgotPasswordDto) {
    return this.auth.forgotPassword(dto);
  }

  @AllowPasswordChange() @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user);
  }

  /** Trả token mới kèm user (mustChangePassword = false). */
  @AllowPasswordChange() @Post('change-password')
  changePassword(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(user, dto);
  }
}

@ApiTags('accounts')
@Controller()
export class AccountsController {
  constructor(private readonly auth: AuthService) {}

  @Roles(Role.OWNER, Role.DEV) @Get('accounts')
  list() {
    return this.auth.listStaffAccounts();
  }

  @Roles(Role.OWNER, Role.DEV) @Post('accounts')
  create(@Body() dto: CreateAccountDto, @CurrentUser() u: AuthUser) {
    return this.auth.createStaffAccount(dto, u);
  }

  @Roles(Role.OWNER, Role.DEV) @Patch('accounts/:id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateAccountDto, @CurrentUser() u: AuthUser) {
    return this.auth.updateAccount(id, dto, u);
  }

  @Roles(Role.OWNER, Role.DEV, Role.RECEPTIONIST) @Post('accounts/:id/reset-password')
  reset(@Param('id', ParseIntPipe) id: number, @Body() dto: ResetPasswordDto, @CurrentUser() u: AuthUser) {
    return this.auth.resetPassword(id, dto, u);
  }

  @Roles(Role.OWNER, Role.DEV, Role.RECEPTIONIST) @Post('customers/:id/account')
  linkCustomer(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    return this.auth.createCustomerAccount(id, u);
  }

  @Roles(Role.OWNER, Role.DEV, Role.RECEPTIONIST) @Get('password-requests')
  requests(@Query('status') status?: string) {
    return this.auth.listResetRequests(status);
  }

  @Roles(Role.OWNER, Role.DEV, Role.RECEPTIONIST) @Post('password-requests/:id')
  handle(@Param('id', ParseIntPipe) id: number, @Body() dto: HandleResetRequestDto, @CurrentUser() u: AuthUser) {
    return this.auth.handleResetRequest(id, dto, u);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([UserAccount, PasswordResetRequest, Customer, Employee])],
  controllers: [AuthController, AccountsController],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}

