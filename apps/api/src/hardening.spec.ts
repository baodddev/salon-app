import { BadRequestException, ForbiddenException, Logger, UnauthorizedException } from '@nestjs/common';
import { PromotionEngine } from './billing/promotion.engine';
import { CommissionCalculator } from './billing/commission.calculator';
import { LoyaltyEngine } from './loyalty/loyalty.engine';
import { isValidVnDate, isValidVnMonth, overlaps, vnDateTime } from './common/time';
import { assertBranch, branchScope } from './common/branch-scope';
import { WorkShift } from './employees/employee.entities';
import { OtpStore, OTP_MAX_ENTRIES, OTP_SEND_COOLDOWN_MS } from './auth/otp';
import { AvailabilityEngine } from './appointments/availability.engine';
import { AuthGuard } from './common/auth.guard';
import { AssignmentRole, CommissionMode, PromotionType, Role, ShiftStatus } from './common/enums';

describe('Hardening unit tests (Phase 2)', () => {
  describe('PromotionEngine.best', () => {
    const promo = (o: any) => ({
      id: 1, name: 'P', type: PromotionType.AMOUNT, value: 30_000,
      memberOnly: false, firstVisitOnly: false, serviceCategory: null, isValidOn: () => true, ...o,
    });

    it('FIXED 4-line overflow repro clamps every line <= amount and conserves exact cap', () => {
      const lines = [
        { key: 0, category: 'CAT', amount: 10_000 },
        { key: 1, category: 'CAT', amount: 10_000 },
        { key: 2, category: 'CAT', amount: 10_000 },
        { key: 3, category: 'CAT', amount: 1 },
      ];
      const r = PromotionEngine.best(null, [promo({ value: 30_000 })], lines, '2026-12-24');
      expect(r.total).toBe(30_000);
      for (const l of lines) {
        const d = r.discounts.get(l.key) ?? 0;
        expect(d).toBeGreaterThanOrEqual(0);
        expect(d).toBeLessThanOrEqual(l.amount);
      }
    });

    it('FIXED base == 0 never yields NaN and returns 0', () => {
      const r = PromotionEngine.best(null, [promo({ value: 1 })], [{ key: 0, category: 'CAT', amount: 0 }, { key: 1, category: 'CAT', amount: 0 }], '2026-12-24');
      expect(r.total).toBe(0);
      expect(Number.isNaN(r.total)).toBe(false);
    });

    it('ignores negative promo values and clamps PERCENT to 100%', () => {
      const lines = [{ key: 0, category: 'CAT', amount: 100_000 }];
      expect(PromotionEngine.best(null, [promo({ type: PromotionType.PERCENT, value: -10 })], lines, '2026-12-24').total).toBe(0);
      expect(PromotionEngine.best(null, [promo({ type: PromotionType.PERCENT, value: 150 })], lines, '2026-12-24').total).toBe(100_000);
    });
  });

  describe('CommissionCalculator', () => {
    const cfg = { serviceName: 'Cắt', price: 1_000_000, rate: 0.1, mode: CommissionMode.PERCENT_SPLIT, leadShare: 0.7, assistantFixedFee: 0 };

    it('rejects negative or >1 shareOverride even when sum == 1', () => {
      expect(() => CommissionCalculator.compute(cfg, [
        { employeeId: 1, role: AssignmentRole.LEAD_STYLIST, shareOverride: 2 },
        { employeeId: 2, role: AssignmentRole.ASSISTANT, shareOverride: -1 },
      ])).toThrow();
    });

    it('rejects duplicate employeeId preventing double personalRate', () => {
      expect(() => CommissionCalculator.compute(cfg, [
        { employeeId: 1, role: AssignmentRole.LEAD_STYLIST, shareOverride: 0.5, personalRate: 0.2 },
        { employeeId: 1, role: AssignmentRole.LEAD_STYLIST, shareOverride: 0.5, personalRate: 0.2 },
      ])).toThrow();
    });

    it('rejects negative fixedFeeOverride and out-of-range rate/leadShare', () => {
      expect(() => CommissionCalculator.compute({ ...cfg, mode: CommissionMode.FIXED_TASK }, [
        { employeeId: 1, role: AssignmentRole.LEAD_STYLIST },
        { employeeId: 2, role: AssignmentRole.ASSISTANT, fixedFeeOverride: -1 },
      ])).toThrow();
      expect(() => CommissionCalculator.compute({ ...cfg, rate: 1.5 }, [{ employeeId: 1, role: AssignmentRole.LEAD_STYLIST }])).toThrow();
      expect(() => CommissionCalculator.compute({ ...cfg, leadShare: -0.1 }, [{ employeeId: 1, role: AssignmentRole.LEAD_STYLIST }])).toThrow();
    });
  });

  describe('LoyaltyEngine.applyLedgerDelta', () => {
    it('conserves exact net points across clawback before refund', () => {
      let state = { points: 0, debt: 0 };
      const e = LoyaltyEngine.earn(100_000); // 10
      state = LoyaltyEngine.applyLedgerDelta(state.points, state.debt, e);
      expect(state).toEqual({ points: 10, debt: 0 });
      state = LoyaltyEngine.applyLedgerDelta(state.points, state.debt, -10);
      expect(state).toEqual({ points: 0, debt: 0 });
      state = LoyaltyEngine.applyLedgerDelta(state.points, state.debt, -e);
      expect(state).toEqual({ points: 0, debt: 10 });
      state = LoyaltyEngine.applyLedgerDelta(state.points, state.debt, 10);
      expect(state).toEqual({ points: 0, debt: 0 });
    });
  });

  describe('Time & Interval helpers', () => {
    it('rejects rollover dates and ISO timestamps', () => {
      expect(isValidVnDate('2026-02-28')).toBe(true);
      expect(isValidVnDate('2026-02-30')).toBe(false);
      expect(isValidVnDate('2026-02-31')).toBe(false);
      expect(isValidVnDate('2026-10-22T00:00:00Z')).toBe(false);
      expect(isValidVnMonth('2026-12')).toBe(true);
      expect(isValidVnMonth('2026-13')).toBe(false);
      expect(() => vnDateTime('2026-02-30', '09:00')).toThrow();
    });

    it('overlaps treats touching intervals as disjoint and nested intervals as overlapping', () => {
      const t = (hm: string) => vnDateTime('2026-12-24', hm);
      expect(overlaps(t('10:00'), t('11:00'), t('11:00'), t('12:00'))).toBe(false);
      expect(overlaps(t('10:00'), t('11:00'), t('10:30'), t('10:45'))).toBe(true);
    });
  });

  describe('Branch scope & guards', () => {
    const deskNoBranch = { accountId: 1, role: Role.RECEPTIONIST, employeeId: 1, customerId: null, branchId: null, name: 'X' };
    const deskB1 = { ...deskNoBranch, branchId: 1 };

    it('throws 403 for scoped user with null branchId and null record branchId', () => {
      expect(() => branchScope(deskNoBranch)).toThrow(ForbiddenException);
      expect(() => assertBranch(deskB1, null)).toThrow(ForbiddenException);
      expect(() => assertBranch(deskB1, 2)).toThrow(ForbiddenException);
    });

    it('throws 400 on malformed requested branchId', () => {
      expect(() => branchScope(deskB1, 'abc')).toThrow(BadRequestException);
      expect(() => branchScope(deskB1, '-1')).toThrow(BadRequestException);
      expect(() => branchScope(deskB1, '1.5')).toThrow(BadRequestException);
    });
  });

  describe('WorkShift.workRanges clamping', () => {
    it('clamps stale leaveStart/leaveEnd outside shortened endTime', () => {
      const s = Object.assign(new WorkShift(), {
        date: '2026-12-24', startTime: '08:00', endTime: '11:00',
        status: ShiftStatus.SCHEDULED, leaveStart: '12:00', leaveEnd: '13:00',
      });
      expect(s.workRanges()).toEqual([{ start: 8 * 60, end: 11 * 60 }]);
    });
  });

  describe('AvailabilityEngine.staffFree second precision', () => {
    it('rejects service ending at 20:00:45 when shift ends at 20:00:00', () => {
      const date = '2026-12-25';
      const engine = new AvailabilityEngine({
        date, services: [],
        stylists: [{ id: 1, name: 'A', active: true, skillIds: [], shifts: [{ start: 8 * 60, end: 20 * 60 }], busy: [] }],
        assistants: [], openTime: '08:00', closeTime: '20:00', slotMinutes: 30, now: vnDateTime(date, '08:00'),
      });
      const start = new Date(vnDateTime(date, '19:30').getTime() + 45_000);
      const end = new Date(start.getTime() + 30 * 60_000);
      expect(engine.staffFree(1, start, end)).toBe(false);
    });
  });

  describe('OtpStore cooldown & AuthGuard DB errors', () => {
    afterEach(() => {
      jest.restoreAllMocks();
      jest.useRealTimers();
    });

    it('enforces send cooldown per phone and caps map size', () => {
      jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
      jest.useFakeTimers({ now: 1_000_000 });
      const otp = new OtpStore();
      expect(otp.send('0901234567')).toBe(true);
      expect(otp.send('0901234567')).toBe(false);
      jest.setSystemTime(1_000_000 + OTP_SEND_COOLDOWN_MS + 1);
      expect(otp.send('0901234567')).toBe(true);
      expect(OTP_MAX_ENTRIES).toBe(10_000);
    });

    it('AuthGuard propagates DB errors instead of swallowing as 401 and enforces tokenVersion', async () => {
      const reflector = { getAllAndOverride: jest.fn().mockReturnValue(false) } as any;
      const jwt = { verify: jest.fn().mockReturnValue({ accountId: 999001, tokenVersion: 0 }) } as any;
      const dsErr = { query: jest.fn().mockRejectedValue(new Error('DB down')) } as any;
      const ctx = { switchToHttp: () => ({ getRequest: () => ({ headers: { authorization: 'Bearer tok' }, params: {} }) }), getHandler: () => ({}), getClass: () => ({}) } as any;
      await expect(new AuthGuard(reflector, jwt, dsErr).canActivate(ctx)).rejects.toThrow('DB down');

      const dsVer = { query: jest.fn().mockResolvedValue([{ active: true, role: Role.OWNER, mustChangePassword: false, tokenVersion: 1, empStatus: null, branchId: null }]) } as any;
      await expect(new AuthGuard(reflector, jwt, dsVer).canActivate(ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });
});
