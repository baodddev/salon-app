import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** Các tham số quy tắc nghiệp vụ, đọc từ biến môi trường (xem .env.example). */
@Injectable()
export class BusinessRulesConfig {
  readonly openTime: string;
  readonly closeTime: string;
  readonly slotMinutes: number;
  readonly cancelLockHours: number;
  readonly graceMinutes: number;
  readonly noShowDepositThreshold: number;
  readonly depositMinDuration: number;
  readonly allowNegativeStock: boolean;
  readonly reminderHours: number;
  readonly depositRate: number;
  readonly depositMinAmount: number;
  readonly depositHoldHours: number;
  readonly checkInEarlyMinutes: number;
  readonly maxOpenAppointments: number;
  readonly reminderWebhookUrl: string | null;
  readonly reminderWebhookToken: string | null;
  readonly salonName: string;
  readonly hotline: string;
  readonly address: string;
  /** Ngưỡng giảm giá thủ công (VND hoặc tỷ lệ subtotal) bắt buộc quản lý/chủ duyệt trước (maker-checker). */
  readonly discountApprovalThreshold: number;
  readonly discountApprovalPercent: number;

  constructor(config: ConfigService) {
    const num = (key: string, fallback: number, opts: { min?: number } = {}) => {
      const raw = config.get<string | number>(key);
      if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
      const n = Number(raw);
      if (!Number.isFinite(n) || (opts.min !== undefined && n < opts.min)) {
        throw new Error(`Biến môi trường ${key} không hợp lệ: "${raw}"`);
      }
      return n;
    };
    this.openTime = config.get('OPEN_TIME', '08:00');
    this.closeTime = config.get('CLOSE_TIME', '20:00');
    this.slotMinutes = num('SLOT_MINUTES', 30, { min: 1 });
    this.cancelLockHours = num('CANCEL_LOCK_HOURS', 2, { min: 0 });
    this.graceMinutes = num('GRACE_MINUTES', 15, { min: 0 });
    this.noShowDepositThreshold = num('NO_SHOW_DEPOSIT_THRESHOLD', 2, { min: 1 });
    this.depositMinDuration = num('DEPOSIT_MIN_DURATION', 90, { min: 0 });
    this.reminderHours = num('REMINDER_HOURS', 24, { min: 0 });
    this.depositRate = num('DEPOSIT_RATE', 0.2, { min: 0 });
    this.depositMinAmount = num('DEPOSIT_MIN_AMOUNT', 100000, { min: 0 });
    this.depositHoldHours = num('DEPOSIT_HOLD_HOURS', 24, { min: 0 });
    this.checkInEarlyMinutes = num('CHECKIN_EARLY_MINUTES', 60, { min: 0 });
    this.maxOpenAppointments = num('MAX_OPEN_APPOINTMENTS', 3, { min: 1 });
    this.reminderWebhookUrl = config.get('REMINDER_WEBHOOK_URL') || null;
    this.reminderWebhookToken = config.get('REMINDER_WEBHOOK_TOKEN') || null;
    this.salonName = config.get('SALON_NAME', 'Atelier Luxury Haircare');
    this.hotline = config.get('SALON_HOTLINE', '028 3822 1111');
    this.address = config.get('SALON_ADDRESS', '12 Nguyễn Huệ, Quận 1, TP.HCM');
    this.allowNegativeStock = String(config.get('ALLOW_NEGATIVE_STOCK', 'false')) === 'true';
    this.discountApprovalThreshold = num('DISCOUNT_APPROVAL_THRESHOLD', 200_000, { min: 0 });
    this.discountApprovalPercent = num('DISCOUNT_APPROVAL_PERCENT', 0.2, { min: 0 });
  }
}
