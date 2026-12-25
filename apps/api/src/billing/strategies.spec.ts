import { AssignmentRole, CommissionMode, PromotionType } from '../common/enums';
import { CommissionCalculator } from './commission.calculator';
import { CommissionStrategyRegistry, type CommissionStrategy } from './commission.strategies';
import { PromotionEngine, type PromoDefinition, type PromoLine } from './promotion.engine';
import { AllOfPromotionSpec, DEFAULT_PROMOTION_SPEC, DiscountStrategyRegistry, type DiscountStrategy } from './promotion.strategies';

describe('Strategy & Specification extensibility (OCP)', () => {
  it('supports registering a custom commission strategy without modifying CommissionCalculator', () => {
    const registry = new CommissionStrategyRegistry();
    const customStrategy: CommissionStrategy = {
      mode: 'CUSTOM_FLAT',
      supports: (m) => m === 'CUSTOM_FLAT',
      compute: ({ people }) =>
        people.map((p) => ({
          employeeId: p.employeeId,
          role: p.role,
          amount: 50_000,
          formula: 'Chiến lược tùy biến',
        })),
    };
    registry.register(customStrategy);

    const out = CommissionCalculator.compute(
      {
        serviceName: 'Cắt tóc',
        price: 500_000,
        rate: 0.1,
        mode: 'CUSTOM_FLAT' as CommissionMode,
        leadShare: 0.7,
        assistantFixedFee: 20_000,
      },
      [
        { employeeId: 1, role: AssignmentRole.LEAD_STYLIST },
        { employeeId: 2, role: AssignmentRole.ASSISTANT },
      ],
      registry,
    );
    expect(out.map((r) => r.amount)).toEqual([50_000, 50_000]);
  });

  it('rejects unregistered commission modes clearly', () => {
    expect(() =>
      CommissionCalculator.compute(
        {
          serviceName: 'Cắt tóc',
          price: 500_000,
          rate: 0.1,
          mode: 'UNKNOWN_MODE' as CommissionMode,
          leadShare: 0.7,
          assistantFixedFee: 20_000,
        },
        [{ employeeId: 1, role: AssignmentRole.LEAD_STYLIST }],
      ),
    ).toThrow(/không được hỗ trợ/);
  });

  it('supports composing custom PromotionSpecification and DiscountStrategy', () => {
    const spec = new AllOfPromotionSpec([
      DEFAULT_PROMOTION_SPEC,
      { isSatisfiedBy: ({ promo }) => !promo.name.includes('EXCLUDED') },
    ]);
    const registry = new DiscountStrategyRegistry();
    const customDiscount: DiscountStrategy = {
      type: 'CAPPED_HALF',
      supports: (t) => t === 'CAPPED_HALF',
      compute: (promo, eligible: PromoLine[]) => {
        const m = new Map<number, number>();
        m.set(eligible[0].key, Math.min(promo.value, Math.floor(eligible[0].amount / 2)));
        return m;
      },
    };
    registry.register(customDiscount);

    const promos: PromoDefinition[] = [
      {
        id: 1,
        name: 'EXCLUDED big promo',
        type: PromotionType.PERCENT,
        value: 50,
        memberOnly: false,
        firstVisitOnly: false,
        serviceCategory: null,
        isValidOn: () => true,
      },
      {
        id: 2,
        name: 'Custom cap promo',
        type: 'CAPPED_HALF' as PromotionType,
        value: 80_000,
        memberOnly: false,
        firstVisitOnly: false,
        serviceCategory: null,
        isValidOn: () => true,
      },
    ];
    const best = PromotionEngine.best(null, promos, [{ key: 1, category: 'CẮT', amount: 300_000 }], '2026-12-26', spec, registry);
    expect(best.promotion?.id).toBe(2);
    expect(best.total).toBe(80_000);
  });
});
