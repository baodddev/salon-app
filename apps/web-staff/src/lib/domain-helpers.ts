import type { User } from '@salon/shared/auth';
import type { Session } from './types';

/** Guard lấy employeeId an toàn (tránh non-null assertion `user!.employeeId!`). */
export function getEmployeeId(user: User | null | undefined): number | null {
  return user && typeof user.employeeId === 'number' && user.employeeId > 0 ? user.employeeId : null;
}

/** Luật nghiệp vụ thống nhất: phiên còn chỉnh sửa được khi đang mở hoặc đang phục vụ. */
export function isSessionEditable(status: Session['status']): boolean {
  return status === 'OPEN' || status === 'IN_SERVICE';
}
