import { BusinessRuleError } from '../business.error';

/** Value Object bất biến đại diện cho số tiền VND nguyên (không âm mặc định khi tạo từ `nonNegative`). */
export class Money {
  private constructor(private readonly value: number) {}

  static of(amount: number): Money {
    if (!Number.isFinite(amount)) {
      throw new BusinessRuleError('BR-06', `Giá trị tiền không hợp lệ: ${amount}`);
    }
    return new Money(Math.round(amount));
  }

  static nonNegative(amount: number, label = 'Số tiền'): Money {
    const m = Money.of(amount);
    if (m.value < 0) {
      throw new BusinessRuleError('BR-06', `${label} không được âm`);
    }
    return m;
  }

  static zero(): Money {
    return new Money(0);
  }

  add(other: Money): Money {
    return Money.of(this.value + other.value);
  }

  subtract(other: Money): Money {
    return Money.of(this.value - other.value);
  }

  percent(rate: number): Money {
    if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
      throw new BusinessRuleError('BR-06', `Tỷ lệ không hợp lệ: ${rate}`);
    }
    return Money.of(this.value * rate);
  }

  clampNonNegative(): Money {
    return this.value < 0 ? Money.zero() : this;
  }

  isNegative(): boolean {
    return this.value < 0;
  }

  equals(other: Money): boolean {
    return this.value === other.value;
  }

  toNumber(): number {
    return this.value;
  }

  format(): string {
    return `${this.value.toLocaleString('vi-VN')} ₫`;
  }
}
