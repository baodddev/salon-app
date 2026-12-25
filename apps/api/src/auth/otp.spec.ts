import { Logger } from '@nestjs/common';
import { OTP_MAX_TRIES, OTP_TTL_MS, OtpStore } from './otp';

describe('OtpStore', () => {
  let sent = '';
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation((msg: string) => void (sent = msg.slice(-6)));
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('mã đúng dùng được một lần', () => {
    const otp = new OtpStore();
    otp.send('0901000111');
    expect(otp.verify('0901000111', '000000x')).toBe('wrong');
    expect(otp.verify('0909999999', sent)).toBe('expired');
    expect(otp.verify('0901000111', sent)).toBe('ok');
    expect(otp.verify('0901000111', sent)).toBe('expired');
  });

  it('nhập sai quá số lần hoặc quá hạn thì mã hết hiệu lực', () => {
    const otp = new OtpStore();
    otp.send('0901000111');
    for (let i = 0; i < OTP_MAX_TRIES; i++) otp.verify('0901000111', 'sai');
    expect(otp.verify('0901000111', sent)).toBe('expired');

    jest.useFakeTimers({ now: 1_000_000 });
    otp.send('0901000222');
    jest.setSystemTime(1_000_000 + OTP_TTL_MS + 1);
    expect(otp.verify('0901000222', sent)).toBe('expired');
  });
});
