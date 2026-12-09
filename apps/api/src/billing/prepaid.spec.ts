import { PrepaidRules } from './prepaid.rules';
import { crc16, vietQrPayload } from './vietqr';

describe('VietQR', () => {
  it('CRC16/CCITT-FALSE đúng vector chuẩn', () => {
    expect(crc16('123456789')).toBe('29B1');
  });

  it('chuỗi QR mang đúng số tài khoản, số tiền, nội dung và CRC khớp', () => {
    const p = vietQrPayload({ bankBin: '970422', accountNo: '0123456789', amount: 150000, content: 'LH260101-001' });
    expect(p.startsWith('000201010212')).toBe(true);
    expect(p).toContain('38'); // merchant account NAPAS
    expect(p).toContain('0006970422' + '0110' + '0123456789');
    expect(p).toContain('0208QRIBFTTA');
    expect(p).toContain('5406150000'); // tag 54: số tiền 150000
    expect(p).toContain('5303704');
    expect(p).toContain('62160812LH260101-001'); // tag 62 > 08: nội dung
    expect(p.slice(-4)).toBe(crc16(p.slice(0, -4)));
  });

  it('từ chối đầu vào sai thay vì sinh QR sai tiền', () => {
    const ok = { bankBin: '970422', accountNo: '0123456789', amount: 1000, content: 'LH1' };
    expect(() => vietQrPayload({ ...ok, amount: 0 })).toThrow();
    expect(() => vietQrPayload({ ...ok, amount: 1.5 })).toThrow();
    expect(() => vietQrPayload({ ...ok, bankBin: 'MB' })).toThrow();
    expect(() => vietQrPayload({ ...ok, content: 'x'.repeat(26) })).toThrow();
  });
});

describe('PrepaidRules', () => {
  const v = { active: true, invoiceId: null, expiresOn: '2026-12-31' };

  it('voucher hết hạn không áp được, ngày cuối vẫn dùng được', () => {
    expect(PrepaidRules.voucherProblem(v, '2026-12-31')).toBeNull();
    expect(PrepaidRules.voucherProblem(v, '2027-01-01')).toMatch(/hết hạn/);
  });

  it('voucher đã dùng hoặc bị vô hiệu không áp được', () => {
    expect(PrepaidRules.voucherProblem({ ...v, invoiceId: 7 }, '2026-12-01')).toMatch(/đã được dùng/);
    expect(PrepaidRules.voucherProblem({ ...v, active: false }, '2026-12-01')).toMatch(/vô hiệu/);
  });

  it('gói hết lần, hết hạn hoặc bị hủy thì không dùng được', () => {
    const p = { active: true, remaining: 1, expiresOn: '2026-12-31' };
    expect(PrepaidRules.packageUsable(p, '2026-12-31')).toBe(true);
    expect(PrepaidRules.packageUsable({ ...p, remaining: 0 }, '2026-12-01')).toBe(false);
    expect(PrepaidRules.packageUsable(p, '2027-01-01')).toBe(false);
    expect(PrepaidRules.packageUsable({ ...p, active: false }, '2026-12-01')).toBe(false);
  });

  it('chọn gói hạn gần nhất còn dùng được', () => {
    const list = [
      { id: 1, active: true, remaining: 3, expiresOn: '2027-06-01' },
      { id: 2, active: true, remaining: 2, expiresOn: '2027-01-15' },
      { id: 3, active: true, remaining: 0, expiresOn: '2026-12-20' },
    ];
    expect(PrepaidRules.pickPackage(list, '2026-12-10')?.id).toBe(2);
    expect(PrepaidRules.pickPackage(list, '2027-02-01')?.id).toBe(1);
    expect(PrepaidRules.pickPackage([], '2026-12-10')).toBeNull();
  });
});
