import { Logger } from '@nestjs/common';
import { randomInt } from 'crypto';

export const OTP_TTL_MS = 5 * 60_000;
export const OTP_MAX_TRIES = 5;
export const OTP_MAX_ENTRIES = 10_000;
export const OTP_SEND_COOLDOWN_MS = 30_000;

/**
 * Mã OTP 6 số xác minh chủ số điện thoại.
 * shortcut: giả lập SMS (mã ghi ra log) và lưu trong bộ nhớ một instance; gửi SMS thật hoặc chạy nhiều instance
 * thì thay `send` bằng nhà cung cấp SMS và lưu mã vào CSDL/Redis.
 */
export class OtpStore {
  private readonly codes = new Map<string, { code: string; exp: number; tries: number; sentAt: number }>();
  private readonly logger = new Logger('OTP');

  send(phone: string): boolean {
    const now = Date.now();
    const prev = this.codes.get(phone);
    if (prev && now - prev.sentAt < OTP_SEND_COOLDOWN_MS && prev.exp > now) {
      return false;
    }
    if (this.codes.size >= OTP_MAX_ENTRIES) {
      for (const [k, v] of this.codes) if (v.exp < now) this.codes.delete(k);
      // Nếu vẫn đầy toàn mã còn hạn thì loại bớt phần tử cũ nhất để chặn DoS bộ nhớ.
      while (this.codes.size >= OTP_MAX_ENTRIES) {
        const oldest = this.codes.keys().next().value;
        if (oldest === undefined) break;
        this.codes.delete(oldest);
      }
    }
    const code = String(randomInt(100000, 1000000));
    this.codes.set(phone, { code, exp: now + OTP_TTL_MS, tries: 0, sentAt: now });
    this.logger.log(`[SMS giả lập] Mã xác minh đăng ký cho ${phone}: ${code}`);
    return true;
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
