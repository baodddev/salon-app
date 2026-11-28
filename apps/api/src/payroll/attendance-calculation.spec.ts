import { WorkShift } from '../employees/employee.entities';
import { ShiftStatus } from '../common/enums';
import { vnDateTime } from '../common/time';
import { attendanceDeduction, attendanceForShift } from './attendance-calculation';
import type { AttendanceRecord } from './attendance.entities';

const date = '2026-11-23';
const at = (time: string) => vnDateTime(date, time);
const shift = Object.assign(new WorkShift(), { date, startTime: '08:00', endTime: '17:00',
  leaveStart: '12:00', leaveEnd: '13:00', status: ShiftStatus.SCHEDULED });
const record = (start: string, end?: string) => ({
  ranges: shift.workRanges(), checkedInAt: at(start), checkedOutAt: end ? at(end) : null,
}) as AttendanceRecord;

it('deducts one thirtieth for a missed shift and nothing for a legacy shift', () => {
  const absence = attendanceForShift(shift, undefined, date, at('18:00'));
  expect(absence.status).toBe('ABSENT');
  expect(attendanceDeduction(6_000_000, absence.missingUnits)).toBe(200_000);
  expect(attendanceForShift(shift, undefined, '2026-11-24', at('18:00')).missingUnits).toBe(0);
});

it('subtracts approved breaks and records early departure and late arrival', () => {
  expect(attendanceForShift(shift, record('08:00:20', '17:00'), date, at('18:00')).workedUnits).toBe(1);
  expect(attendanceForShift(shift, record('09:00', '16:00'), date, at('18:00')))
    .toMatchObject({ workedUnits: 0.75, missingUnits: 0.25, late: true, early: true });
});

it('keeps missing checkout provisional and applies no reduction to a future shift', () => {
  expect(attendanceForShift(shift, record('08:00'), date, at('18:00')))
    .toMatchObject({ status: 'MISSING_CHECKOUT', missingUnits: 0 });
  expect(attendanceForShift(shift, undefined, date, at('07:00')))
    .toMatchObject({ status: 'PENDING', missingUnits: 0 });
});
