import { Logger } from '@nestjs/common';
import { randomInt } from 'crypto';

export const OTP_TTL_MS = 5 * 60_000;
export const OTP_MAX_TRIES = 5;

/**
 * Mã OTP 6 số xác minh chủ số điện thoại.
 * shortcut: giả lập SMS (mã ghi ra log) và lưu trong bộ nhớ một instance; gửi SMS thật hoặc chạy nhiều instance
 * thì thay `send` bằng nhà cung cấp SMS và lưu mã vào CSDL/Redis.
 */
export class OtpStore {
  private readonly codes = new Map<string, { code: string; exp: number; tries: number }>();
  private readonly logger = new Logger('OTP');

  send(phone: string): void {
    const code = String(randomInt(100000, 1000000));
    if (this.codes.size > 10000) for (const [k, v] of this.codes) if (v.exp < Date.now()) this.codes.delete(k);
    this.codes.set(phone, { code, exp: Date.now() + OTP_TTL_MS, tries: 0 });
    this.logger.log(`[SMS giả lập] Mã xác minh đăng ký cho ${phone}: ${code}`);
  }

  /** 'ok' thì mã bị dùng hết; 'expired' = chưa gửi, hết hạn hoặc nhập sai quá số lần. */
  verify(phone: string, code: string): 'ok' | 'wrong' | 'expired' {
    const o = this.codes.get(phone);
    if (!o || o.exp < Date.now() || o.tries >= OTP_MAX_TRIES) return 'expired';
    if (o.code !== code.trim()) {
      o.tries++;
      return 'wrong';
    }
    this.codes.delete(phone);
    return 'ok';
  }
}
