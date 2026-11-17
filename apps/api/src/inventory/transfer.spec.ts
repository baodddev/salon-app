import { BusinessRuleError } from '../common/business.error';
import { applyTransfer } from './transfer';

describe('Chuyển kho giữa hai chi nhánh (SL-07)', () => {
  it('xuất ở chi nhánh gửi, nhập ở chi nhánh nhận, tổng tồn toàn hệ thống không đổi', () => {
    const from = { stock: 10 };
    const to = { stock: 4 };
    expect(applyTransfer(from, to, 6)).toEqual({ from: 4, to: 10 });
    expect(from.stock + to.stock).toBe(14);
  });

  it('chi nhánh gửi không đủ hàng thì từ chối và không đổi tồn', () => {
    const from = { stock: 3 };
    const to = { stock: 0 };
    expect(() => applyTransfer(from, to, 4)).toThrow(/không đủ chuyển/);
    expect([from.stock, to.stock]).toEqual([3, 0]);
  });

  it('số lượng 0, âm hoặc số lẻ bị từ chối', () => {
    const from = { stock: 5 };
    const to = { stock: 0 };
    for (const q of [0, -2, 1.5]) expect(() => applyTransfer(from, to, q)).toThrow(BusinessRuleError);
    expect([from.stock, to.stock]).toEqual([5, 0]);
  });

  it('cấu hình cho phép tồn âm thì vẫn chuyển được', () => {
    const from = { stock: 1 };
    const to = { stock: 2 };
    expect(applyTransfer(from, to, 3, true)).toEqual({ from: -2, to: 5 });
  });
});
