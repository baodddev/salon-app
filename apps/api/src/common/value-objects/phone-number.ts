import { BusinessRuleError } from '../business.error';
import { PHONE_MSG, PHONE_RE } from '../validation';

/** Value Object bất biến chuẩn hóa và kiểm tra số điện thoại di động VN. */
export class PhoneNumber {
  private constructor(private readonly normalized: string) {}

  static parse(raw: string): PhoneNumber {
    const digits = (raw ?? '').replace(/[\s.\-()]/g, '');
    if (!PHONE_RE.test(digits)) {
      throw new BusinessRuleError('PHONE', PHONE_MSG);
    }
    return new PhoneNumber(digits);
  }

  static tryParse(raw: string | null | undefined): PhoneNumber | null {
    if (!raw) return null;
    const digits = raw.replace(/[\s.\-()]/g, '');
    return PHONE_RE.test(digits) ? new PhoneNumber(digits) : null;
  }

  toString(): string {
    return this.normalized;
  }

  masked(): string {
    return `${this.normalized.slice(0, 3)} ••• ${this.normalized.slice(-3)}`;
  }

  equals(other: PhoneNumber): boolean {
    return this.normalized === other.normalized;
  }
}
