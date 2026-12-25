import { createTransport } from 'nodemailer';

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
}

/** Phần tối thiểu của transport nodemailer mà nhắc lịch cần — thay bằng transport giả trong unit test. */
export interface MailTransport {
  sendMail(message: { from: string; to: string; subject: string; text: string }): Promise<unknown>;
}

/**
 * Gửi email nhắc lịch qua SMTP (SL-12, FR-25).
 * Không cấu hình SMTP_HOST thì mailer tắt hẳn: hệ thống vẫn chạy và nhắc lịch chỉ ghi log như cũ.
 */
export class ReminderMailer {
  private readonly transport: MailTransport | null;
  readonly from: string;

  constructor(cfg: SmtpConfig | null, transport?: MailTransport) {
    this.from = cfg?.from ?? '';
    this.transport = transport ?? (cfg ? createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      connectionTimeout: 10_000,
      socketTimeout: 10_000,
      auth: cfg.user ? { user: cfg.user, pass: cfg.pass ?? '' } : undefined,
    }) : null);
  }

  get enabled(): boolean {
    return !!this.transport;
  }

  async send(to: string, subject: string, text: string): Promise<void> {
    if (!this.transport) return;
    await this.transport.sendMail({ from: this.from, to, subject, text });
  }

  /** Đọc cấu hình từ biến môi trường (SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD, SMTP_FROM). */
  static fromEnv(get: (key: string) => string | undefined): ReminderMailer {
    const host = get('SMTP_HOST');
    if (!host) return new ReminderMailer(null);
    return new ReminderMailer({
      host,
      port: Number(get('SMTP_PORT') ?? 587),
      secure: String(get('SMTP_SECURE') ?? 'false') === 'true',
      user: get('SMTP_USER'),
      pass: get('SMTP_PASSWORD'),
      from: get('SMTP_FROM') ?? 'Atelier Luxury Haircare <no-reply@atelier.vn>',
    });
  }
}
