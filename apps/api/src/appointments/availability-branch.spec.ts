import { AvailabilityEngine, EngineEmployee, EngineService } from './availability.engine';
import { vnDateTime } from '../common/time';

/**
 * Khung giờ trống tính riêng cho từng chi nhánh (SL-07): bộ máy chỉ nhận giờ mở cửa, ca làm việc,
 * ngày nghỉ và thiết bị của chi nhánh đang xét — dữ liệu chi nhánh khác không được truyền vào.
 */
describe('AvailabilityEngine theo chi nhánh (SL-07)', () => {
  const date = '2026-10-23';
  const now = vnDateTime('2026-10-22', '12:00');
  const cut: EngineService = { id: 1, name: 'Cắt', durationMinutes: 30, needsAssistant: false, assistantMinutes: 0, bookable: true };
  const stylist = (id: number, o: Partial<EngineEmployee> = {}): EngineEmployee => ({
    id, name: `Thợ ${id}`, active: true, skillIds: [1], shifts: [{ start: 9 * 60, end: 21 * 60 }], busy: [], ...o,
  });
  const engine = (o: any = {}) => new AvailabilityEngine({ date, services: [cut], stylists: [stylist(10)], assistants: [], openTime: '09:00', closeTime: '21:00', slotMinutes: 30, now, ...o });

  it('dùng giờ mở/đóng cửa của chi nhánh: 20:30 vẫn nhận, 20:45 thì không', () => {
    expect(engine().check('20:30').available).toBe(true);
    expect(engine({ closeTime: '20:30' }).check('20:30').rule).toBe('BR-03');
  });

  it('chỉ thấy thợ của chi nhánh mình: chi nhánh không có thợ thì hết khung giờ', () => {
    expect(engine().check('10:00').available).toBe(true);
    expect(engine({ stylists: [] }).check('10:00').rule).toBe('BR-04');
  });

  it('ca làm việc của chi nhánh khác (08:00–17:00) không mở được giờ sau 17:00', () => {
    const other = stylist(11, { shifts: [{ start: 8 * 60, end: 17 * 60 }] });
    expect(engine({ stylists: [other] }).check('18:00').rule).toBe('BR-02');
  });

  it('ngày nghỉ của chi nhánh chặn giờ, ngày khác thì không', () => {
    expect(engine({ closedReason: 'Chi nhánh nghỉ tổng vệ sinh' }).check('10:00').rule).toBe('CLOSED');
    expect(engine().check('10:00').available).toBe(true);
  });
});
