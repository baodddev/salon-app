import { PromotionType } from '../common/enums';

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

/**
 * Chọn MỘT chương trình khuyến mãi có lợi nhất cho khách (mục 3.5):
 * xác định khách → kiểm tra thành viên → điều kiện → tính mức giảm theo dòng dịch vụ.
 */
export class PromotionEngine {
  static best(customer: PromoCustomer | null, promos: PromoDefinition[], lines: PromoLine[], date: string): PromoResult {
    let best: PromoResult = { promotion: null, discounts: new Map(), total: 0 };
    for (const p of promos) {
      if (!Number.isFinite(p.value) || p.value <= 0) continue;
      if (!p.isValidOn(date)) continue;
      if (p.memberOnly && !customer?.isMember) continue;
      if (p.firstVisitOnly && (!customer || customer.firstVisitPromoUsed)) continue;
      const eligible = lines.filter((l) => l.amount > 0 && (!p.serviceCategory || l.category === p.serviceCategory));
      if (eligible.length === 0) continue;
      const discounts = new Map<number, number>();
      if (p.type === PromotionType.PERCENT) {
        const pct = Math.min(100, p.value);
        for (const l of eligible) discounts.set(l.key, Math.min(l.amount, Math.round((l.amount * pct) / 100)));
      } else {
        // Giảm số tiền cố định, phân bổ theo tỷ lệ giá các dòng và kẹp 0 <= d <= line.amount (không bao giờ chia 0 hay âm).
        const base = eligible.reduce((s, l) => s + l.amount, 0);
        if (base <= 0) continue;
        const cap = Math.min(Math.round(p.value), base);
        const alloc = eligible.map((l) => ({ key: l.key, max: l.amount, d: Math.min(l.amount, Math.floor((cap * l.amount) / base)) }));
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
      }
      const total = [...discounts.values()].reduce((s, x) => s + x, 0);
      if (Number.isFinite(total) && total > best.total) best = { promotion: p, discounts, total };
    }
    return best;
  }
}
