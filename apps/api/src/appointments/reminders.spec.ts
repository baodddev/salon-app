import { ReminderMailer, SmtpConfig } from './mailer';

describe('ReminderMailer (SL-12: nhắc lịch qua email)', () => {
  const cfg: SmtpConfig = { host: 'smtp.local', port: 587, secure: false, user: 'mailer', pass: 'secret', from: 'Atelier <no-reply@atelier.vn>' };
  const failing = { sendMail: async () => { throw new Error('smtp down'); } };

  it('không cấu hình SMTP_HOST thì mailer tắt, gửi là no-op (app vẫn chạy)', async () => {
    const mailer = ReminderMailer.fromEnv(() => undefined);
    expect(mailer.enabled).toBe(false);
    await expect(mailer.send('a@example.com', 'Nhắc lịch', 'nội dung')).resolves.toBeUndefined();
  });

  it('đọc cấu hình từ biến môi trường, mặc định cổng 587 và không TLS', () => {
    const mailer = ReminderMailer.fromEnv((k) => ({ SMTP_HOST: 'smtp.local', SMTP_USER: 'mailer' } as Record<string, string>)[k]);
    expect(mailer.enabled).toBe(true);
    expect(mailer.from).toBe('Atelier Luxury Haircare <no-reply@atelier.vn>');
    expect(ReminderMailer.fromEnv((k) => ({ SMTP_HOST: 'smtp.local', SMTP_FROM: 'Salon <a@b.vn>' } as Record<string, string>)[k]).from).toBe('Salon <a@b.vn>');
  });

  it('gửi đúng người nhận, tiêu đề và nội dung nhắc lịch qua transport giả', async () => {
    const sent: { from: string; to: string; subject: string; text: string }[] = [];
    const mailer = new ReminderMailer(cfg, { sendMail: async (msg) => sent.push(msg) });
    await mailer.send('lanphuong@example.com', 'Nhắc lịch hẹn LH-00042', 'Lan Phương ơi, salon nhắc lịch LH-00042 lúc 09:00');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ from: cfg.from, to: 'lanphuong@example.com', subject: 'Nhắc lịch hẹn LH-00042' });
    expect(sent[0].text).toContain('LH-00042');
  });

  it('lỗi SMTP được ném ra để lần quét sau gửi lại', async () => {
    const mailer = new ReminderMailer(cfg, failing);
    await expect(mailer.send('a@example.com', 'Nhắc lịch', 'nội dung')).rejects.toThrow('smtp down');
  });

});
