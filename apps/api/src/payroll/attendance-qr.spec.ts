import { JwtService } from '@nestjs/jwt';
import type { DataSource } from 'typeorm';
import type { AuthUser } from '../common/auth.decorators';
import { Role } from '../common/enums';
import type { AuditService } from '../common/shared.services';
import { vnDateString } from '../common/time';
import { AttendanceService } from './attendance.module-parts';

describe('attendance QR credentials', () => {
  const jwt = new JwtService({ secret: 'test-attendance-secret' });
  const desk: AuthUser = { accountId: 5, employeeId: 5, customerId: null, branchId: 1, role: Role.RECEPTIONIST, name: 'Desk' };
  const claims = () => ({ employeeId: 1, branchId: 1, date: vnDateString(new Date()), checkout: false });
  const transaction = jest.fn();
  const service = new AttendanceService({ transaction } as unknown as DataSource, {} as AuditService, jwt);

  it.each([
    ['expired', () => jwt.sign(claims(), { audience: 'salon-attendance', expiresIn: -1 }), false],
    ['different audience', () => jwt.sign(claims(), { audience: 'another-purpose' }), false],
    ['different date', () => jwt.sign({ ...claims(), date: '2000-01-01' }, { audience: 'salon-attendance' }), false],
    ['different punch direction', () => jwt.sign(claims(), { audience: 'salon-attendance' }), true],
  ] as const)('rejects an %s token before the attendance transaction', async (_, createToken, checkout) => {
    await expect(service.punch({ qrToken: createToken() }, desk, checkout))
      .rejects.toMatchObject({ status: 403 });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects a submission mixing PIN and QR credentials', async () => {
    await expect(service.punch({ qrToken: 'token', employeeCode: 'ST-001', pin: '123456' }, desk, false))
      .rejects.toMatchObject({ status: 400 });
    expect(transaction).not.toHaveBeenCalled();
  });
});
