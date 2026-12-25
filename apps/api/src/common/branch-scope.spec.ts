import { ForbiddenException } from '@nestjs/common';
import { AuthUser } from './auth.decorators';
import { assertBranch, branchScope } from './branch-scope';
import { Role } from './enums';

const user = (role: Role, branchId: number | null = 1) => ({ accountId: 1, role, employeeId: 1, customerId: null, branchId, name: 'x' }) as AuthUser;

describe('branchScope', () => {
  it('chủ salon chọn chi nhánh qua query, bỏ trống = tất cả', () => {
    expect(branchScope(user(Role.OWNER), '2')).toBe(2);
    expect(branchScope(user(Role.OWNER), undefined)).toBeNull();
  });

  it('khách / chưa đăng nhập không bị khóa chi nhánh', () => {
    expect(branchScope(null, 2)).toBe(2);
    expect(branchScope(user(Role.CUSTOMER, null), 2)).toBe(2);
  });

  it.each([Role.RECEPTIONIST, Role.BRANCH_MANAGER, Role.STYLIST])('%s luôn bị khóa vào chi nhánh mình', (role) => {
    expect(branchScope(user(role), undefined)).toBe(1);
    expect(branchScope(user(role), '1')).toBe(1);
    expect(() => branchScope(user(role), '2')).toThrow(ForbiddenException);
    expect(() => assertBranch(user(role), 2)).toThrow(ForbiddenException);
    expect(() => assertBranch(user(role), null)).toThrow(ForbiddenException);
    expect(() => branchScope(user(role, null))).toThrow(ForbiddenException);
  });
  it('chủ salon không bị chặn bởi assertBranch(null)', () => {
    expect(() => assertBranch(user(Role.OWNER, null), null)).not.toThrow();
  });
});
