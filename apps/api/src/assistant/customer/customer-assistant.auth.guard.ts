import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuthUser } from '../../common/auth.decorators';
import { EmployeeStatus, Role } from '../../common/enums';

type StrictAccountRow = {
  active: boolean;
  role: Role;
  mustChangePassword: boolean;
  tokenVersion: number;
  empStatus: EmployeeStatus | null;
  branchId: number | null;
};

/**
 * Guard riêng cho route `@Public()` của CustomerAssistant:
 * - Không gửi `Authorization` -> cho phép Guest (`req.user = null`).
 * - Gửi `Authorization` hỏng / hết hạn / tài khoản bị khóa / nhân viên nghỉ / lệch `tokenVersion` -> ném `401`.
 * - Tài khoản đang `mustChangePassword === true` -> ném `403`.
 * Không bao giờ âm thầm hạ quyền Bearer token lỗi xuống Guest.
 */
@Injectable()
export class CustomerStrictAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    @InjectDataSource() private readonly ds: DataSource,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers?.['authorization'];
    if (!header || !String(header).trim()) {
      req.user = null;
      return true;
    }

    const match = String(header).match(/^Bearer\s+(.+)$/i);
    if (!match) {
      throw new UnauthorizedException('Phiên đăng nhập không hợp lệ');
    }

    let claims: AuthUser & { tokenVersion?: number };
    try {
      claims = this.jwt.verify<AuthUser & { tokenVersion?: number }>(match[1].trim());
    } catch {
      throw new UnauthorizedException('Phiên đăng nhập đã hết hạn hoặc không hợp lệ');
    }

    if (!claims?.accountId || !Number.isInteger(Number(claims.accountId))) {
      throw new UnauthorizedException('Phiên đăng nhập không hợp lệ');
    }

    const [row]: StrictAccountRow[] = await this.ds.query(
      `SELECT a.active, a.role, a."mustChangePassword", COALESCE(a."tokenVersion", 0) AS "tokenVersion",
              e.status AS "empStatus", e."branchId"
         FROM user_accounts a
         LEFT JOIN employees e ON e.id = a."employeeId"
        WHERE a.id = $1`,
      [claims.accountId],
    );

    if (!row) throw new UnauthorizedException('Phiên đăng nhập không còn hiệu lực');
    if (!row.active) throw new UnauthorizedException('Tài khoản đã bị khóa — liên hệ salon');
    if (row.empStatus === EmployeeStatus.INACTIVE) {
      throw new UnauthorizedException('Tài khoản nhân viên đã ngừng hoạt động');
    }
    if ((claims.tokenVersion ?? 0) !== (row.tokenVersion ?? 0)) {
      throw new UnauthorizedException('Phiên đăng nhập đã hết hiệu lực — vui lòng đăng nhập lại');
    }
    if (row.mustChangePassword) {
      throw new ForbiddenException('Bạn cần đổi mật khẩu trước khi tiếp tục');
    }

    req.user = {
      accountId: claims.accountId,
      role: row.role,
      employeeId: claims.employeeId ?? null,
      customerId: claims.customerId ?? null,
      branchId: row.branchId ?? null,
      name: claims.name,
    } satisfies AuthUser;

    return true;
  }
}
