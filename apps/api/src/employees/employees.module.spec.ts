import { ROLES_KEY } from '../common/auth.decorators';
import { BusinessRuleError } from '../common/business.error';
import { Role } from '../common/enums';
import { EmployeesController, EmployeesService } from './employees.module';

describe('EmployeesModule Phase 1 fixes', () => {
  it('blocks deleting a shift that already has attendance records', async () => {
    const m = {
      findOne: jest.fn().mockResolvedValue({ id: 5, date: '2026-12-26', startTime: '08:00', endTime: '17:00', employee: { id: 1, fullName: 'An' } }),
      count: jest.fn().mockResolvedValue(1),
      delete: jest.fn(),
    };
    const ds = { transaction: jest.fn((fn: any) => fn(m)) } as any;
    const svc = new EmployeesService({} as any, {} as any, {} as any, {} as any, ds, {} as any, {} as any, {} as any, {} as any, {} as any);

    await expect(
      svc.deleteShift(5, { accountId: 1, role: Role.OWNER, employeeId: 1, customerId: null, branchId: null, name: 'Chủ salon' }),
    ).rejects.toBeInstanceOf(BusinessRuleError);
    expect(m.delete).not.toHaveBeenCalled();
  });

  it('allows RECEPTIONIST and BRANCH_MANAGER to request and list their own leave', () => {
    for (const method of ['leave', 'myLeaves'] as const) {
      const roles = Reflect.getMetadata(ROLES_KEY, EmployeesController.prototype[method]) as Role[];
      expect(roles).toEqual(expect.arrayContaining([Role.STYLIST, Role.ASSISTANT, Role.RECEPTIONIST, Role.BRANCH_MANAGER]));
    }
  });

  it('prevents an employee from cancelling another employee pending leave request', async () => {
    const req = { id: 9, status: 'PENDING', date: '2026-12-27', fromTime: '09:00', toTime: '11:00', employee: { id: 2, fullName: 'Bình' } };
    const m = { query: jest.fn(), findOne: jest.fn().mockResolvedValue(req), delete: jest.fn() };
    const ds = { transaction: jest.fn((fn: any) => fn(m)) } as any;
    const svc = new EmployeesService({} as any, {} as any, {} as any, {} as any, ds, {} as any, { log: jest.fn() } as any, {} as any, {} as any, {} as any);

    await expect(
      svc.cancelLeave(9, { accountId: 1, role: Role.STYLIST, employeeId: 1, customerId: null, branchId: 1, name: 'An' }),
    ).rejects.toBeInstanceOf(BusinessRuleError);
    expect(m.delete).not.toHaveBeenCalled();
  });

  it('allows an employee to cancel their own pending leave request with audit log', async () => {
    const req = { id: 9, status: 'PENDING', date: '2026-12-27', fromTime: '09:00', toTime: '11:00', employee: { id: 1, fullName: 'An' } };
    const audit = { log: jest.fn() };
    const m = { query: jest.fn(), findOne: jest.fn().mockResolvedValue(req), delete: jest.fn() };
    const ds = { transaction: jest.fn((fn: any) => fn(m)) } as any;
    const svc = new EmployeesService({} as any, {} as any, {} as any, {} as any, ds, {} as any, audit as any, {} as any, {} as any, {} as any);

    await expect(
      svc.cancelLeave(9, { accountId: 1, role: Role.STYLIST, employeeId: 1, customerId: null, branchId: 1, name: 'An' }),
    ).resolves.toEqual({ ok: true });
    expect(m.delete).toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(expect.anything(), 'LEAVE_CANCEL', 'LeaveRequest', 9, expect.any(String), req, null, m);
  });
});
