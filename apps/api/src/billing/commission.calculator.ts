import { AssignmentRole, CommissionMode } from '../common/enums';
import { BusinessRuleError } from '../common/business.error';
import { Money } from '../common/value-objects';
import { applyPersonalRateOverlay, CommissionStrategyRegistry } from './commission.strategies';

export interface CommissionServiceConfig {
  serviceName: string;
  /** Giá thực tế của dịch vụ sau giảm giá dòng. */
  price: number;
  rate: number;
  mode: CommissionMode;
  leadShare: number;
  assistantFixedFee: number;
}

export interface CommissionParticipant {
  employeeId: number;
  role: AssignmentRole;
  shareOverride?: number | null;
  fixedFeeOverride?: number | null;
  /** Chính sách hoa hồng riêng của nhân viên (Employee.commissionRate); có giá trị thì thay phần chia của dịch vụ. */
  personalRate?: number | null;
}

export interface CommissionResult {
  employeeId: number;
  role: AssignmentRole;
  amount: number;
  formula: string;
}

const DEFAULT_REGISTRY = new CommissionStrategyRegistry();

/**
 * Facade tính hoa hồng cho một dịch vụ có nhiều nhân viên (mục 3.8.4, BR-19).
 * Thực thi chi tiết được ủy quyền cho `CommissionStrategyRegistry` + `applyPersonalRateOverlay` (Strategy + Decorator).
 */
export class CommissionCalculator {
  static compute(
    cfg: CommissionServiceConfig,
    people: CommissionParticipant[],
    registry: CommissionStrategyRegistry = DEFAULT_REGISTRY,
  ): CommissionResult[] {
    this.validateParticipants(people);
    this.validateConfig(cfg);

    const leads = people.filter((p) => p.role === AssignmentRole.LEAD_STYLIST);
    const assistants = people.filter((p) => p.role === AssignmentRole.ASSISTANT);
    if (leads.length === 0) {
      throw new BusinessRuleError('BR-19', `Dịch vụ "${cfg.serviceName}" chưa có thợ chính`);
    }
    const pool = Money.nonNegative(cfg.price, 'Giá').percent(cfg.rate).toNumber();
    const strategy = registry.resolve(cfg.mode);
    const baseResults = strategy.compute({ cfg, people, leads, assistants, pool });
    return applyPersonalRateOverlay(baseResults, cfg, people);
  }

  private static validateParticipants(people: CommissionParticipant[]): void {
    const seenIds = new Set<number>();
    for (const p of people) {
      if (seenIds.has(p.employeeId)) {
        throw new BusinessRuleError('BR-19', 'Một nhân viên không được phân công lặp trên cùng một dịch vụ');
      }
      seenIds.add(p.employeeId);
      if (p.personalRate != null && (!Number.isFinite(p.personalRate) || p.personalRate < 0 || p.personalRate > 1)) {
        throw new BusinessRuleError('BR-19', 'Tỷ lệ hoa hồng cá nhân phải nằm trong [0, 1]');
      }
      if (p.shareOverride != null && (!Number.isFinite(p.shareOverride) || p.shareOverride < 0 || p.shareOverride > 1)) {
        throw new BusinessRuleError('BR-19', 'Tỷ lệ chia hoa hồng phải nằm trong [0, 1]');
      }
      if (p.fixedFeeOverride != null && (!Number.isFinite(p.fixedFeeOverride) || p.fixedFeeOverride < 0)) {
        throw new BusinessRuleError('BR-19', 'Định mức cố định không được âm');
      }
    }
  }

  private static validateConfig(cfg: CommissionServiceConfig): void {
    if (!Number.isFinite(cfg.price) || cfg.price < 0) {
      throw new BusinessRuleError('BR-06', 'Giá không được âm');
    }
    if (!Number.isFinite(cfg.rate) || cfg.rate < 0 || cfg.rate > 1) {
      throw new BusinessRuleError('BR-19', 'Tỷ lệ quỹ hoa hồng phải nằm trong [0, 1]');
    }
    if (!Number.isFinite(cfg.leadShare) || cfg.leadShare < 0 || cfg.leadShare > 1) {
      throw new BusinessRuleError('BR-19', 'Tỷ lệ thợ chính phải nằm trong [0, 1]');
    }
    if (!Number.isFinite(cfg.assistantFixedFee) || cfg.assistantFixedFee < 0) {
      throw new BusinessRuleError('BR-19', 'Định mức thợ phụ không được âm');
    }
  }
}
