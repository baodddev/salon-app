import { minutesOf, vnDateTime } from '../common/time';
import type { AttendanceRecord } from './attendance.entities';
import type { WorkShift } from '../employees/employee.entities';

const MINUTE = 60_000;

export function attendanceForShift(shift: WorkShift, record: AttendanceRecord | undefined, effectiveDate: string, now: Date) {
  const ranges = record?.ranges ?? shift.workRanges();
  const midnight = vnDateTime(shift.date, '00:00').getTime();
  const elapsed = (at: Date) => Math.floor((at.getTime() - midnight) / MINUTE);
  const first = ranges[0]?.start ?? 0;
  const last = ranges.at(-1)?.end ?? minutesOf(shift.endTime);
  const late = !!record && elapsed(record.checkedInAt) > first;
  const early = !!record?.checkedOutAt && elapsed(record.checkedOutAt) < last;
  const base = { late, early, workedUnits: 0, missingUnits: 0 };
  if (shift.date < effectiveDate) return { ...base, status: 'LEGACY' };
  if (record?.checkedOutAt) {
    const expected = ranges.reduce((sum, range) => sum + range.end - range.start, 0);
    const worked = ranges.reduce((sum, range) => sum + Math.max(0, Math.min(range.end, elapsed(record.checkedOutAt!))
      - Math.max(range.start, elapsed(record.checkedInAt))), 0);
    const fraction = expected > 0 ? worked / expected : 0;
    return { ...base, workedUnits: fraction, missingUnits: 1 - fraction, status: 'COMPLETE' };
  }
  if (elapsed(now) < last) return { ...base, status: record ? 'OPEN' : 'PENDING' };
  return record ? { ...base, status: 'MISSING_CHECKOUT' } : { ...base, missingUnits: 1, status: 'ABSENT' };
}

export function attendanceDeduction(baseSalary: number, missingUnits: number) {
  return Math.min(baseSalary, Math.round(baseSalary * missingUnits / 30));
}
