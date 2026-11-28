import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ALLOW_MUST_CHANGE_KEY, AuthUser, BRANCH_OF_KEY, PUBLIC_KEY, ROLES_KEY } from './auth.decorators';
import { assertBranch, isBranchScoped } from './branch-scope';
import { EmployeeStatus, Role } from './enums';

/**
 * Guard toàn cục: đọc JWT (nếu có), đối chiếu trạng thái tài khoản trong CSDL, chặn endpoint nội bộ
 * khi chưa đăng nhập (NFR-05), kiểm tra vai trò (NFR-06) và chi nhánh của bản ghi (`@BranchOf`, SL-08).
 * Trạng thái khóa / nghỉ việc / bắt đổi mật khẩu / vai trò / chi nhánh lấy từ CSDL, cache tối đa ACCOUNT_CACHE_MS
 * để khỏi truy vấn mỗi request; khóa tài khoản / đổi mật khẩu gọi `forgetAccount` nên có hiệu lực ngay.
 */
type AccountRow = { active: boolean; role: Role; mustChangePassword: boolean; empStatus: EmployeeStatus | null; branchId: number | null };

export const ACCOUNT_CACHE_MS = 5000;
/** shortcut: cache trong bộ nhớ từng instance; chạy nhiều instance thì việc xóa cache chỉ có tác dụng ở instance đó (instance khác chậm tối đa ACCOUNT_CACHE_MS). */
const accountCache = new Map<number, { row: AccountRow | undefined; exp: number }>();

/** Xóa cache để thay đổi tài khoản (khóa, đổi/cấp lại mật khẩu) có hiệu lực ngay ở request kế tiếp. */
export function forgetAccount(accountId: number) {
  accountCache.delete(accountId);
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    @InjectDataSource() private readonly ds: DataSource,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const targets = [ctx.getHandler(), ctx.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets);
    const header: string | undefined = req.headers['authorization'];
    let mustChange = false;
    let blocked: string | null = null;
    if (header?.startsWith('Bearer ')) {
      try {
        const claims = this.jwt.verify<AuthUser>(header.slice(7));
        const row = await this.account(claims.accountId);
        if (!row) blocked = 'Phiên đăng nhập không còn hiệu lực';
        else if (!row.active) blocked = 'Tài khoản đã bị khóa — liên hệ chủ salon';
        else if (row.empStatus === EmployeeStatus.INACTIVE) blocked = 'Nhân viên đã nghỉ việc, tài khoản không còn hiệu lực';
        else {
          req.user = { ...claims, role: row.role, branchId: row.branchId };
          mustChange = row.mustChangePassword;
        }
      } catch {
        req.user = undefined;
      }
    }
    if (isPublic) return true;
    if (blocked) throw new UnauthorizedException(blocked);
    if (!req.user) throw new UnauthorizedException('Vui lòng đăng nhập');
    if (mustChange && !this.reflector.getAllAndOverride<boolean>(ALLOW_MUST_CHANGE_KEY, targets)) {
      throw new ForbiddenException('Bạn cần đổi mật khẩu trước khi tiếp tục');
    }
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, targets);
    if (roles?.length && !roles.includes(req.user.role)) {
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này');
    }
    const branchOf = this.reflector.getAllAndOverride<{ table: string; param: string }>(BRANCH_OF_KEY, targets);
    const recordId = branchOf && Number(req.params?.[branchOf.param]);
    if (recordId && isBranchScoped(req.user)) {
      const [rec] = await this.ds.query(`SELECT "branchId" FROM "${branchOf.table}" WHERE id = $1`, [recordId]);
      assertBranch(req.user, rec?.branchId);
    }
    return true;
  }

  private async account(id: number): Promise<AccountRow | undefined> {
    const hit = accountCache.get(id);
    if (hit && hit.exp > Date.now()) return hit.row;
    const [row]: AccountRow[] = await this.ds.query(
      `SELECT a.active, a.role, a."mustChangePassword", e.status AS "empStatus", e."branchId"
         FROM user_accounts a LEFT JOIN employees e ON e.id = a."employeeId" WHERE a.id = $1`,
      [id],
    );
    if (accountCache.size > 10000) accountCache.clear();
    accountCache.set(id, { row, exp: Date.now() + ACCOUNT_CACHE_MS });
    return row;
  }
}
