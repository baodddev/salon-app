import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Role } from './enums';

export const ROLES_KEY = 'roles';
export const PUBLIC_KEY = 'public';
export const ALLOW_MUST_CHANGE_KEY = 'allowMustChange';
export const BRANCH_OF_KEY = 'branchOf';

/**
 * Giới hạn endpoint theo vai trò (bảng phân quyền 5.3).
 * Quản lý chi nhánh được làm mọi việc của lễ tân (trong chi nhánh mình) nên tự thêm vào nơi cho phép lễ tân.
 */
export const Roles = (...roles: Role[]) =>
  SetMetadata(ROLES_KEY, roles.includes(Role.RECEPTIONIST) && !roles.includes(Role.BRANCH_MANAGER) ? [...roles, Role.BRANCH_MANAGER] : roles);

/** Endpoint không cần đăng nhập (xem dịch vụ, đặt lịch khách vãng lai...). */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/** Endpoint vẫn gọi được khi tài khoản còn bị buộc đổi mật khẩu (xem thông tin mình, đổi mật khẩu). */
export const AllowPasswordChange = () => SetMetadata(ALLOW_MUST_CHANGE_KEY, true);

/**
 * Bản ghi trong route (`:param`) thuộc bảng `table` có cột "branchId": AuthGuard trả 403 nếu nhân viên
 * khác chi nhánh với bản ghi (SL-08). Chủ salon và khách không bị giới hạn.
 */
export const BranchOf = (table: string, param = 'id') => SetMetadata(BRANCH_OF_KEY, { table, param });

export interface AuthUser {
  accountId: number;
  role: Role;
  employeeId: number | null;
  customerId: number | null;
  /** Chi nhánh của nhân viên (null với khách). AuthGuard lấy lại từ CSDL nên đổi chi nhánh có hiệu lực ngay. */
  branchId: number | null;
  name: string;
}

/** Lấy người dùng đang đăng nhập (null nếu endpoint Public và chưa đăng nhập). */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser | null => {
  return ctx.switchToHttp().getRequest().user ?? null;
});
