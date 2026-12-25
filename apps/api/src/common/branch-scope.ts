import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AuthUser } from './auth.decorators';
import { Role } from './enums';

/** Vai trò chỉ được làm việc trên dữ liệu chi nhánh của mình. Chủ salon xem mọi chi nhánh; khách không gắn chi nhánh. */
const SCOPED = [Role.BRANCH_MANAGER, Role.RECEPTIONIST, Role.STYLIST, Role.ASSISTANT];

export const isBranchScoped = (user: AuthUser | null | undefined): user is AuthUser => !!user && SCOPED.includes(user.role);

function parseBranchId(requested?: string | number | null): number | null {
  if (requested === undefined || requested === null || requested === '') return null;
  const n = Number(requested);
  if (!Number.isInteger(n) || n <= 0) throw new BadRequestException('branchId không hợp lệ');
  return n;
}

/**
 * Chi nhánh dùng để lọc dữ liệu (SL-08).
 * - Chủ salon / khách / chưa đăng nhập: chi nhánh chọn qua `?branchId=` (bỏ trống = tất cả).
 * - Nhân viên: luôn là chi nhánh của mình (bắt buộc non-null); hỏi chi nhánh khác → 403.
 */
export function branchScope(user: AuthUser | null | undefined, requested?: string | number | null): number | null {
  const want = parseBranchId(requested);
  if (!isBranchScoped(user)) return want;
  if (!user.branchId) throw new ForbiddenException('Tài khoản chưa được gắn chi nhánh làm việc');
  if (want && want !== user.branchId) throw new ForbiddenException('Bạn chỉ được thao tác trên dữ liệu chi nhánh của mình');
  return user.branchId;
}

/** Chặn nhân viên đụng tới bản ghi thuộc chi nhánh khác hoặc chưa gắn chi nhánh. */
export function assertBranch(user: AuthUser | null | undefined, branchId: number | null | undefined): void {
  if (!isBranchScoped(user)) return;
  if (!user.branchId) throw new ForbiddenException('Tài khoản chưa được gắn chi nhánh làm việc');
  if (!branchId) throw new ForbiddenException('Bản ghi không thuộc chi nhánh của bạn');
  if (branchId !== user.branchId) throw new ForbiddenException('Bạn chỉ được thao tác trên dữ liệu chi nhánh của mình');
}
