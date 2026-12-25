import { PromotionType } from '../common/enums';
import type { PromoCustomer, PromoDefinition, PromoLine } from './promotion.engine';

export interface PromotionEligibilityContext {
  promo: PromoDefinition;
  customer: PromoCustomer | null;
  date: string;
  branchId?: number | null;
}

/** Specification Pattern kiểm tra điều kiện áp dụng khuyến mãi (ghép linh hoạt bằng `AllOfSpec`). */
export interface PromotionSpecification {
  isSatisfiedBy(ctx: PromotionEligibilityContext): boolean;
}

export class PositiveValueSpec implements PromotionSpecification {
  isSatisfiedBy({ promo }: PromotionEligibilityContext): boolean {
    return Number.isFinite(promo.value) && promo.value > 0;
  }
}

export class ActiveDateSpec implements PromotionSpecification {
  isSatisfiedBy({ promo, date }: PromotionEligibilityContext): boolean {
    return promo.isValidOn(date);
  }
}

export class MemberOnlySpec implements PromotionSpecification {
  isSatisfiedBy({ promo, customer }: PromotionEligibilityContext): boolean {
    return !promo.memberOnly || Boolean(customer?.isMember);
  }
}

export class FirstVisitSpec implements PromotionSpecification {
  isSatisfiedBy({ promo, customer }: PromotionEligibilityContext): boolean {
    return !promo.firstVisitOnly || Boolean(customer && !customer.firstVisitPromoUsed);
  }
}

export class BranchScopeSpec implements PromotionSpecification {
  isSatisfiedBy({ promo, branchId }: PromotionEligibilityContext): boolean {
    if (!promo.branch?.id) return true;
    return promo.branch.id === branchId;
  }
}

export class AllOfPromotionSpec implements PromotionSpecification {
  constructor(private readonly specs: PromotionSpecification[]) {}

  isSatisfiedBy(ctx: PromotionEligibilityContext): boolean {
    return this.specs.every((spec) => spec.isSatisfiedBy(ctx));
  }
}

export const DEFAULT_PROMOTION_SPEC: PromotionSpecification = new AllOfPromotionSpec([
  new PositiveValueSpec(),
  new ActiveDateSpec(),
  new MemberOnlySpec(),
  new FirstVisitSpec(),
  new BranchScopeSpec(),
]);

/** Strategy Pattern tính phân bổ giảm giá theo từng dòng dịch vụ. */
export interface DiscountStrategy {
  readonly type: string;
  supports(type: string): boolean;
  compute(promo: PromoDefinition, eligible: PromoLine[]): Map<number, number>;
}

export class PercentDiscountStrategy implements DiscountStrategy {
  readonly type = PromotionType.PERCENT;

  supports(type: string): boolean {
    return type === this.type;
  }

  compute(promo: PromoDefinition, eligible: PromoLine[]): Map<number, number> {
    const discounts = new Map<number, number>();
    const pct = Math.min(100, promo.value);
    for (const line of eligible) {
      discounts.set(line.key, Math.min(line.amount, Math.round((line.amount * pct) / 100)));
    }
    return discounts;
  }
}

/** Giảm số tiền cố định, phân bổ theo tỷ lệ giá các dòng và kẹp `0 <= d <= line.amount`. */
export class FixedAmountDiscountStrategy implements DiscountStrategy {
  readonly type = PromotionType.AMOUNT;

  supports(type: string): boolean {
    return type === this.type;
  }

  compute(promo: PromoDefinition, eligible: PromoLine[]): Map<number, number> {
    const discounts = new Map<number, number>();
    const base = eligible.reduce((s, l) => s + l.amount, 0);
    if (base <= 0) return discounts;
    const cap = Math.min(Math.round(promo.value), base);
    const alloc = eligible.map((l) => ({
      key: l.key,
      max: l.amount,
      d: Math.min(l.amount, Math.floor((cap * l.amount) / base)),
    }));
    let rem = cap - alloc.reduce((s, x) => s + x.d, 0);
    // Phần lẻ phân bổ +1 ₫ từ cuối về đầu cho các dòng còn dư dung lượng giảm (d < max).
    for (let i = alloc.length - 1; i >= 0 && rem > 0; i--) {
      const room = alloc[i].max - alloc[i].d;
      if (room > 0) {
        const add = Math.min(room, rem);
        alloc[i].d += add;
        rem -= add;
      }
    }
    for (const x of alloc) discounts.set(x.key, x.d);
    return discounts;
  }
}

export class DiscountStrategyRegistry {
  private readonly strategies: DiscountStrategy[];

  constructor(strategies: DiscountStrategy[] = [new PercentDiscountStrategy(), new FixedAmountDiscountStrategy()]) {
    this.strategies = [...strategies];
  }

  register(strategy: DiscountStrategy): void {
    const idx = this.strategies.findIndex((s) => s.type === strategy.type);
    if (idx >= 0) this.strategies[idx] = strategy;
    else this.strategies.push(strategy);
  }

  resolve(type: string): DiscountStrategy | undefined {
    return this.strategies.find((s) => s.supports(type));
  }
}
