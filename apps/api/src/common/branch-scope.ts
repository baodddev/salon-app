import { ForbiddenException } from '@nestjs/common';
import { AuthUser } from './auth.decorators';
import { Role } from './enums';

/** Vai trò chỉ được làm việc trên dữ liệu chi nhánh của mình. Chủ salon xem mọi chi nhánh; khách không gắn chi nhánh. */
const SCOPED = [Role.BRANCH_MANAGER, Role.RECEPTIONIST, Role.STYLIST, Role.ASSISTANT];

export const isBranchScoped = (user: AuthUser | null | undefined): user is AuthUser => !!user && SCOPED.includes(user.role);

/**
 * Chi nhánh dùng để lọc dữ liệu (SL-08).
 * - Chủ salon / khách / chưa đăng nhập: chi nhánh chọn qua `?branchId=` (bỏ trống = tất cả).
 * - Nhân viên: luôn là chi nhánh của mình; hỏi chi nhánh khác → 403.
 */
export function branchScope(user: AuthUser | null | undefined, requested?: string | number | null): number | null {
  const want = requested ? Number(requested) || null : null;
  if (!isBranchScoped(user)) return want;
  if (want && want !== user.branchId) throw new ForbiddenException('Bạn chỉ được thao tác trên dữ liệu chi nhánh của mình');
  return user.branchId;
}

/** Chặn nhân viên đụng tới bản ghi thuộc chi nhánh khác. */
export function assertBranch(user: AuthUser | null | undefined, branchId: number | null | undefined): void {
  if (branchId) branchScope(user, branchId);
}
