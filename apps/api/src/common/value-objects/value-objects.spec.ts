import { Role } from '../enums';
import { UserAccount } from '../../auth/user-account.entity';
import { Customer } from '../../customers/customer.entity';
import { Employee } from '../../employees/employee.entities';
import { Invoice, InvoiceItem } from '../../billing/billing.entities';
import { InvoiceItemType } from '../enums';
import { Money, PhoneNumber, TimeRange, entityRef } from './index';

describe('Value Objects & Domain Invariants', () => {
  describe('Money', () => {
    it('supports immutable integer arithmetic and formatting', () => {
      const a = Money.nonNegative(100_000);
      const b = Money.of(25_400.6);
      expect(a.add(b).toNumber()).toBe(125_401);
      expect(a.subtract(Money.of(150_000)).clampNonNegative().toNumber()).toBe(0);
      expect(a.percent(0.1).toNumber()).toBe(10_000);
      expect(a.toNumber()).toBe(100_000);
      expect(a.format()).toContain('100.000');
    });

    it('rejects negative and invalid values', () => {
      expect(() => Money.nonNegative(-1)).toThrow();
      expect(() => Money.of(Number.NaN)).toThrow();
      expect(() => Money.of(1000).percent(1.5)).toThrow();
    });
  });

  describe('TimeRange', () => {
    const t = (hm: string) => new Date(`2026-12-26T${hm}:00+07:00`);

    it('checks duration, overlaps, contains, and covers accurately', () => {
      const r1 = TimeRange.of(t('09:00'), t('10:30'));
      const r2 = TimeRange.of(t('10:00'), t('11:00'));
      const r3 = TimeRange.of(t('10:30'), t('11:30'));
      const inner = TimeRange.of(t('09:15'), t('10:00'));
      expect(r1.durationMinutes()).toBe(90);
      expect(r1.overlaps(r2)).toBe(true);
      expect(r1.overlaps(r3)).toBe(false);
      expect(r1.contains(t('09:00'))).toBe(true);
      expect(r1.contains(t('10:30'))).toBe(false);
      expect(r1.covers(inner)).toBe(true);
    });

    it('rejects inverted or empty intervals', () => {
      expect(() => TimeRange.of(t('10:00'), t('10:00'))).toThrow();
      expect(() => TimeRange.of(t('11:00'), t('10:00'))).toThrow();
    });
  });

  describe('PhoneNumber', () => {
    it('normalizes valid VN phone numbers and rejects anonymous/invalid ones', () => {
      const p = PhoneNumber.parse('090 123-4567');
      expect(p.toString()).toBe('0901234567');
      expect(p.masked()).toBe('090 ••• 567');
      expect(p.equals(PhoneNumber.parse('0901234567'))).toBe(true);
      expect(() => PhoneNumber.parse('0000000000')).toThrow();
      expect(PhoneNumber.tryParse('abc')).toBeNull();
    });
  });

  describe('UserAccount.assertValidLink', () => {
    it('enforces XOR between CUSTOMER and staff links', () => {
      const cust = Object.assign(new UserAccount(), { role: Role.CUSTOMER, customer: entityRef<Customer>(1), employee: null });
      expect(() => cust.assertValidLink()).not.toThrow();

      const staff = Object.assign(new UserAccount(), { role: Role.STYLIST, customer: null, employee: entityRef<Employee>(2) });
      expect(() => staff.assertValidLink()).not.toThrow();

      const invalidBoth = Object.assign(new UserAccount(), { role: Role.CUSTOMER, customer: entityRef<Customer>(1), employee: entityRef<Employee>(2) });
      expect(() => invalidBoth.assertValidLink()).toThrow();

      const invalidNone = Object.assign(new UserAccount(), { role: Role.OWNER, customer: null, employee: null });
      expect(() => invalidNone.assertValidLink()).toThrow();
    });
  });

  describe('Invoice.previewTotalsWithout', () => {
    it('recomputes subtotal, discount, and total without mutating items', () => {
      const i1 = Object.assign(new InvoiceItem(), { id: 1, type: InvoiceItemType.SERVICE, unitPrice: 200_000, quantity: 1, discount: 20_000 });
      const i2 = Object.assign(new InvoiceItem(), { id: 2, type: InvoiceItemType.PRODUCT, unitPrice: 100_000, quantity: 2, discount: 0 });
      const inv = Object.assign(new Invoice(), { items: [i1, i2] });
      const preview = inv.previewTotalsWithout(2);
      expect(preview.remainingItems).toHaveLength(1);
      expect(preview.subtotal).toBe(200_000);
      expect(preview.discountTotal).toBe(20_000);
      expect(preview.total).toBe(180_000);
      expect(inv.items).toHaveLength(2);
    });
  });
});
