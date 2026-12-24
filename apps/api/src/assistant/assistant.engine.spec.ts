import { extractChairCode, extractDate, extractDateRange, extractPhone, extractStylistCode, extractTime, parseCommand } from './assistant.engine';

const SERVICES = [
  { id: 1, name: 'Cắt tóc thiết kế', code: 'CAT' },
  { id: 2, name: 'Nhuộm màu thời trang', code: 'NHUOM' },
  { id: 3, name: 'Uốn phục hồi', code: 'UON' },
];

describe('assistant.engine', () => {
  const today = '2026-12-24';

  it('extracts Vietnamese phone, time, date, stylist, and services for quick booking', () => {
    const parsed = parseCommand('Đặt chị Lan 0901234567 cắt + nhuộm 15h hôm nay ST-001', today, SERVICES);
    expect(parsed.intent).toBe('BOOK_APPOINTMENT');
    expect(parsed.entities.phone).toBe('0901234567');
    expect(parsed.entities.time).toBe('15:00');
    expect(parsed.entities.date).toBe('2026-12-24');
    expect(parsed.entities.stylistCode).toBe('ST-001');
    expect(parsed.entities.customerName).toBe('Lan');
    expect(parsed.entities.serviceIds).toEqual([1, 2]);
  });

  it('parses afternoon phrasing and tomorrow date', () => {
    expect(extractTime('3h30 chiều')).toBe('15:30');
    expect(extractDate('ngày mai', today)).toBe('2026-12-25');
    expect(extractPhone('+84 901 234 567')).toBe('0901234567');
    expect(extractStylistCode('st2')).toBe('ST-002');
    expect(extractChairCode('ghế 3')).toBe('GHE-03');
  });

  it('recognizes slash commands and natural operational questions instantly', () => {
    expect(parseCommand('/doanh-thu', today, SERVICES).intent).toBe('REVENUE_TODAY');
    expect(parseCommand('Doanh thu hôm nay CN1 vs CN2', today, SERVICES).intent).toBe('REVENUE_TODAY');
    expect(parseCommand('hàng sắp hết trong kho', today, SERVICES).intent).toBe('LOW_STOCK');
    expect(parseCommand('còn ghế nào trống', today, SERVICES).intent).toBe('FREE_CHAIRS');
    expect(parseCommand('duyệt đơn nghỉ phép', today, SERVICES).intent).toBe('PENDING_LEAVES');
    expect(parseCommand('check-in anh Minh 0909888777', today, SERVICES).intent).toBe('CHECK_IN');
    expect(parseCommand('hoa hồng tháng trước', today, SERVICES).intent).toBe('MY_COMMISSION');
  });

  it('extracts Vietnamese date ranges for revenue queries', () => {
    const fri = '2026-12-25'; // Friday
    expect(extractDateRange('doanh thu tuan truoc', fri)).toEqual({
      from: '2026-12-14',
      to: '2026-12-20',
      label: 'tuần trước',
    });
    expect(extractDateRange('doanh thu tuần này', fri)).toEqual({
      from: '2026-12-21',
      to: '2026-12-25',
      label: 'tuần này',
    });
    expect(extractDateRange('doanh thu tháng này', fri)).toEqual({
      from: '2026-12-01',
      to: '2026-12-25',
      label: 'tháng này',
    });
    expect(extractDateRange('doanh thu tháng trước', fri)).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
      label: 'tháng trước',
    });
    expect(extractDateRange('doanh thu hôm qua', fri)).toEqual({
      from: '2026-12-24',
      to: '2026-12-24',
      label: 'hôm qua',
    });
    expect(extractDateRange('doanh thu 7 ngày qua', fri)).toEqual({
      from: '2026-12-19',
      to: '2026-12-25',
      label: '7 ngày qua',
    });
    expect(extractDateRange('doanh thu tháng 11', fri)).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
      label: 'tháng 11/2026',
    });
  });
});
