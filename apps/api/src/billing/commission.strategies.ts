import { AssignmentRole, CommissionMode } from '../common/enums';
import { BusinessRuleError } from '../common/business.error';
import type { CommissionParticipant, CommissionResult, CommissionServiceConfig } from './commission.calculator';

export interface CommissionContext {
  cfg: CommissionServiceConfig;
  people: CommissionParticipant[];
  leads: CommissionParticipant[];
  assistants: CommissionParticipant[];
  pool: number;
}

/** Strategy tính chia hoa hồng theo chế độ của dịch vụ (OCP: thêm mode mới chỉ cần đăng ký strategy). */
export interface CommissionStrategy {
  readonly mode: string;
  supports(mode: string): boolean;
  compute(ctx: CommissionContext): CommissionResult[];
}

export const formatCommissionPct = (x: number) => `${Math.round(x * 1000) / 10}%`;

function splitEvenly(total: number, count: number): number[] {
  const base = Math.floor(total / count);
  const arr = Array.from({ length: count }, () => base);
  arr[0] += total - base * count;
  return arr;
}

/** Chiến lược khoán cố định cho thợ phụ; thợ chính chia đều phần quỹ còn lại. */
export class FixedTaskCommissionStrategy implements CommissionStrategy {
  readonly mode = CommissionMode.FIXED_TASK;

  supports(mode: string): boolean {
    return mode === this.mode;
  }

  compute({ cfg, leads, assistants, pool }: CommissionContext): CommissionResult[] {
    const out: CommissionResult[] = assistants.map((a) => ({
      employeeId: a.employeeId,
      role: a.role,
      amount: a.fixedFeeOverride ?? cfg.assistantFixedFee,
      formula: 'Định mức cố định / lượt',
    }));
    const fixedTotal = out.reduce((s, r) => s + r.amount, 0);
    const remaining = Math.max(0, pool - fixedTotal);
    splitEvenly(remaining, leads.length).forEach((amt, i) =>
      out.unshift({
        employeeId: leads[i].employeeId,
        role: AssignmentRole.LEAD_STYLIST,
        amount: amt,
        formula: `Quỹ ${formatCommissionPct(cfg.rate)} trừ định mức thợ phụ`,
      }),
    );
    return out;
  }
}

/** Chiến lược chia theo tỷ lệ % quỹ hoa hồng (hỗ trợ ghi đè `shareOverride`, tổng phải = 100%). */
export class PercentSplitCommissionStrategy implements CommissionStrategy {
  readonly mode = CommissionMode.PERCENT_SPLIT;

  supports(mode: string): boolean {
    return mode === this.mode;
  }

  compute({ cfg, people, leads, assistants, pool }: CommissionContext): CommissionResult[] {
    const hasOverride = people.some((p) => p.shareOverride != null);
    let shares: number[];
    if (hasOverride) {
      if (people.some((p) => p.shareOverride == null)) {
        throw new BusinessRuleError('BR-19', 'Khi chia tay, mọi nhân viên của dịch vụ đều phải có tỷ lệ');
      }
      shares = people.map((p) => p.shareOverride as number);
    } else if (assistants.length === 0) {
      shares = people.map(() => 1 / leads.length);
    } else {
      shares = people.map((p) =>
        p.role === AssignmentRole.LEAD_STYLIST ? cfg.leadShare / leads.length : (1 - cfg.leadShare) / assistants.length,
      );
    }
    const sum = shares.reduce((s, x) => s + x, 0);
    if (Math.abs(sum - 1) > 0.0001) {
      throw new BusinessRuleError('BR-19', `Tổng tỷ lệ chia hoa hồng phải bằng 100% (hiện ${formatCommissionPct(sum)})`);
    }
    const amounts = shares.map((s) => Math.floor(pool * s));
    amounts[amounts.length - 1] += pool - amounts.reduce((s, x) => s + x, 0);
    return people.map((p, i) => ({
      employeeId: p.employeeId,
      role: p.role,
      amount: amounts[i],
      formula: `Quỹ ${formatCommissionPct(cfg.rate)} × ${formatCommissionPct(shares[i])}`,
    }));
  }
}

/** Decorator áp chính sách hoa hồng cá nhân (`Employee.commissionRate`) đè lên kết quả mặc định. */
export function applyPersonalRateOverlay(
  results: CommissionResult[],
  cfg: CommissionServiceConfig,
  people: CommissionParticipant[],
): CommissionResult[] {
  return results.map((r) => {
    const rate = people.find((p) => p.employeeId === r.employeeId && p.role === r.role)?.personalRate;
    return rate == null
      ? r
      : { ...r, amount: Math.round(cfg.price * rate), formula: `Chính sách nhân viên ${formatCommissionPct(rate)} × giá` };
  });
}

export class CommissionStrategyRegistry {
  private readonly strategies: CommissionStrategy[];

  constructor(strategies: CommissionStrategy[] = [new FixedTaskCommissionStrategy(), new PercentSplitCommissionStrategy()]) {
    this.strategies = [...strategies];
  }

  register(strategy: CommissionStrategy): void {
    const idx = this.strategies.findIndex((s) => s.mode === strategy.mode);
    if (idx >= 0) this.strategies[idx] = strategy;
    else this.strategies.push(strategy);
  }

  resolve(mode: string): CommissionStrategy {
    const strategy = this.strategies.find((s) => s.supports(mode));
    if (!strategy) {
      throw new BusinessRuleError('BR-19', `Chế độ chia hoa hồng không được hỗ trợ: ${mode}`);
    }
    return strategy;
  }
}
