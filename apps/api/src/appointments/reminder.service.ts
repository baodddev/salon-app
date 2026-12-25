import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BusinessRulesConfig } from '../common/business-rules.config';
import { AuditService } from '../common/shared.services';
import { addMinutes, vnDateString, vnTimeString } from '../common/time';
import { NOTIFICATION_CHANNELS, NotificationChannel, NotificationMessage } from './notification-channel';

/**
 * Tách khỏi `AppointmentsService` (SRP + DIP):
 * - Chạy cron nhắc lịch (FR-25) và tự hủy lịch quá hạn cọc.
 * - Phụ thuộc vào abstraction `NotificationChannel[]` thay vì hardcode SMTP / fetch.
 */
@Injectable()
export class ReminderJobService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('NhacLich');
  private reminderTimer?: NodeJS.Timeout;
  private tickInFlight = false;

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly rules: BusinessRulesConfig,
    private readonly audit: AuditService,
    @Inject(NOTIFICATION_CHANNELS) private readonly channels: NotificationChannel[],
  ) {}

  now(): Date {
    return new Date();
  }

  onModuleInit(): void {
    const tick = () => {
      if (this.tickInFlight) return;
      this.tickInFlight = true;
      Promise.allSettled([this.sendReminders(), this.expireUnpaidDeposits()])
        .then((rs) => rs.forEach((r) => r.status === 'rejected' && this.logger.error(r.reason)))
        .finally(() => {
          this.tickInFlight = false;
        });
    };
    this.reminderTimer = setInterval(tick, 5 * 60_000);
    this.reminderTimer.unref();
    tick();
  }

  onModuleDestroy(): void {
    clearInterval(this.reminderTimer);
  }

  async sendReminders(now = this.now()): Promise<number> {
    const [rows]: [{ id: number; code: string; startAt: Date; fullName: string; phone: string; email: string | null }[]] =
      await this.ds.query(
        `UPDATE appointments a SET "remindedAt" = $1
           FROM customers c
          WHERE c.id = a."customerId" AND a."remindedAt" IS NULL
            AND a.status IN ('BOOKED', 'CONFIRMED') AND a."startAt" > $1 AND a."startAt" <= $2
         RETURNING a.id, a.code, a."startAt", c."fullName", c.phone, c.email`,
        [now, addMinutes(now, this.rules.reminderHours * 60)],
      );

    for (const r of rows) {
      const at = new Date(r.startAt);
      const text = `Salon nhắc lịch ${r.code} lúc ${vnTimeString(at)} ngày ${vnDateString(at).split('-').reverse().join('/')}. Đổi/hủy vui lòng báo trước ${this.rules.cancelLockHours} giờ.`;
      const msg: NotificationMessage = {
        phone: r.phone,
        fullName: r.fullName,
        email: r.email,
        appointmentCode: r.code,
        startAt: at,
        subject: `${this.rules.salonName}: nhắc lịch hẹn ${r.code}`,
        text,
      };
      const eligible = this.channels.filter((c) => c.canSend(msg));
      const delivered: string[] = [];
      for (const ch of eligible) {
        try {
          await ch.send(msg);
          delivered.push(ch.describe(msg));
        } catch (e) {
          this.logger.warn(`Gửi nhắc ${r.code} qua ${ch.describe(msg)} lỗi (${(e as Error).message})`);
        }
      }
      if (!eligible.length) {
        this.logger.log(`[nhắc lịch - chưa cấu hình SMTP/webhook] ${r.phone} (${r.fullName}): ${text}`);
      } else if (!delivered.length) {
        await this.ds.query('UPDATE appointments SET "remindedAt" = NULL WHERE id = $1', [r.id]);
        continue;
      }
      const via = delivered.length ? ` qua ${delivered.join(', ')}` : ' (chưa cấu hình kênh gửi)';
      await this.audit.log(null, 'APPOINTMENT_REMINDER', 'Appointment', r.id, `Đã gửi nhắc lịch ${r.code} tới ${r.phone}${via}: ${text}`);
    }
    return rows.length;
  }

  /** Lịch cần cọc mà quá DEPOSIT_HOLD_HOURS chưa thu cọc thì tự hủy để nhả chỗ (không tính no-show). */
  async expireUnpaidDeposits(now = this.now()): Promise<number> {
    const [rows]: [{ id: number; code: string }[]] = await this.ds.query(
      `UPDATE appointments SET status = 'CANCELLED', "statusReason" = $2, "updatedAt" = now()
        WHERE "depositStatus" = 'REQUIRED' AND status IN ('BOOKED', 'CONFIRMED') AND "createdAt" < $1
       RETURNING id, code`,
      [addMinutes(now, -this.rules.depositHoldHours * 60), `Quá ${this.rules.depositHoldHours} giờ chưa đặt cọc, hệ thống tự hủy`],
    );
    for (const r of rows) {
      await this.audit.log(null, 'APPOINTMENT_CANCEL', 'Appointment', r.id, `Tự hủy lịch ${r.code}: quá hạn đặt cọc`);
    }
    return rows.length;
  }
}
