import { UnauthorizedException } from '@nestjs/common';
import { ACCOUNT_CACHE_MS, AuthGuard, forgetAccount } from './auth.guard';
import { Role } from './enums';

describe('AuthGuard cache tài khoản', () => {
  const row = { active: true, role: Role.RECEPTIONIST, mustChangePassword: false, empStatus: null };
  const query = jest.fn();
  const guard = new AuthGuard(
    { getAllAndOverride: () => undefined } as any,
    { verify: () => ({ accountId: 42, role: Role.RECEPTIONIST }) } as any,
    { query } as any,
  );
  const ctx = () =>
    ({ getHandler: () => null, getClass: () => null, switchToHttp: () => ({ getRequest: () => ({ headers: { authorization: 'Bearer t' } }) }) }) as any;

  beforeEach(() => {
    forgetAccount(42);
    query.mockReset().mockResolvedValue([row]);
  });
  afterEach(() => jest.useRealTimers());

  it('trong thời gian cache chỉ truy vấn CSDL một lần', async () => {
    await guard.canActivate(ctx());
    await guard.canActivate(ctx());
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('tài khoản vừa bị khóa: bị chặn ngay khi xóa cache', async () => {
    await expect(guard.canActivate(ctx())).resolves.toBe(true);
    query.mockResolvedValue([{ ...row, active: false }]);
    forgetAccount(42);
    await expect(guard.canActivate(ctx())).rejects.toThrow(UnauthorizedException);
  });

  it('tài khoản vừa bị khóa ở nơi khác: bị chặn sau khi cache hết hạn', async () => {
    jest.useFakeTimers({ now: 1_000_000 });
    await expect(guard.canActivate(ctx())).resolves.toBe(true);
    query.mockResolvedValue([{ ...row, active: false }]);
    await expect(guard.canActivate(ctx())).resolves.toBe(true);
    jest.setSystemTime(1_000_000 + ACCOUNT_CACHE_MS + 1);
    await expect(guard.canActivate(ctx())).rejects.toThrow('khóa');
  });
});
