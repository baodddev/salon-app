import { PromotionType } from '../common/enums';
import {
  DEFAULT_PROMOTION_SPEC,
  DiscountStrategyRegistry,
  type PromotionSpecification,
} from './promotion.strategies';

export interface PromoCustomer {
  isMember: boolean;
  firstVisitPromoUsed: boolean;
}

export interface PromoDefinition {
  id: number;
  name: string;
  type: PromotionType;
  value: number;
  memberOnly: boolean;
  firstVisitOnly: boolean;
  serviceCategory: string | null;
  branch?: { id: number } | null;
  isValidOn(date: string): boolean;
}

export interface PromoLine {
  key: number;
  category: string;
  amount: number;
}

export interface PromoResult {
  promotion: PromoDefinition | null;
  /** Giảm giá theo từng dòng (key -> số tiền). */
  discounts: Map<number, number>;
  total: number;
}

const DEFAULT_DISCOUNT_REGISTRY = new DiscountStrategyRegistry();

/**
 * Facade chọn MỘT chương trình khuyến mãi có lợi nhất cho khách (mục 3.5).
 * Thực thi chi tiết được ủy quyền cho `PromotionSpecification` + `DiscountStrategyRegistry` (Specification + Strategy).
 */
export class PromotionEngine {
  static best(
    customer: PromoCustomer | null,
    promos: PromoDefinition[],
    lines: PromoLine[],
    date: string,
    spec: PromotionSpecification = DEFAULT_PROMOTION_SPEC,
    registry: DiscountStrategyRegistry = DEFAULT_DISCOUNT_REGISTRY,
    branchId: number | null = null,
  ): PromoResult {
    let best: PromoResult = { promotion: null, discounts: new Map(), total: 0 };
    for (const promo of promos) {
      if (!spec.isSatisfiedBy({ promo, customer, date, branchId })) continue;
      const eligible = lines.filter((l) => l.amount > 0 && (!promo.serviceCategory || l.category === promo.serviceCategory));
      if (eligible.length === 0) continue;
      const strategy = registry.resolve(promo.type);
      if (!strategy) continue;
      const discounts = strategy.compute(promo, eligible);
      const total = [...discounts.values()].reduce((s, x) => s + x, 0);
      if (Number.isFinite(total) && total > best.total) {
        best = { promotion: promo, discounts, total };
      }
    }
    return best;
  }
}
