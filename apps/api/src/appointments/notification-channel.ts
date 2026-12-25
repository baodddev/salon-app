import { ReminderMailer } from './mailer';

export interface NotificationMessage {
  phone: string;
  fullName: string;
  email: string | null;
  appointmentCode: string;
  startAt: Date;
  subject: string;
  text: string;
}

/** Strategy Pattern + DIP cho kênh gửi nhắc lịch (thêm Zalo/SMS/Push chỉ cần đăng ký channel mới). */
export interface NotificationChannel {
  describe(msg: NotificationMessage): string;
  canSend(msg: NotificationMessage): boolean;
  send(msg: NotificationMessage): Promise<void>;
}

export const NOTIFICATION_CHANNELS = Symbol('NOTIFICATION_CHANNELS');

export class EmailNotificationChannel implements NotificationChannel {
  constructor(private readonly mailer: ReminderMailer) {}

  describe(msg: NotificationMessage): string {
    return `email ${msg.email ?? ''}`;
  }

  canSend(msg: NotificationMessage): boolean {
    return this.mailer.enabled && Boolean(msg.email);
  }

  async send(msg: NotificationMessage): Promise<void> {
    if (!msg.email) return;
    await this.mailer.send(msg.email, msg.subject, `${msg.fullName} ơi, ${msg.text}`);
  }
}

export class WebhookNotificationChannel implements NotificationChannel {
  constructor(
    private readonly url: string | null | undefined,
    private readonly token?: string | null,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  describe(): string {
    return 'webhook';
  }

  canSend(): boolean {
    return Boolean(this.url);
  }

  async send(msg: NotificationMessage): Promise<void> {
    if (!this.url) return;
    const res = await this.fetchImpl(this.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: JSON.stringify({
        phone: msg.phone,
        fullName: msg.fullName,
        appointmentCode: msg.appointmentCode,
        startAt: msg.startAt.toISOString(),
        message: msg.text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  }
}
