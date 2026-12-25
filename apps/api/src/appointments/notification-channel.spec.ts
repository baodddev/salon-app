import { NotificationChannel, NotificationMessage } from './notification-channel';
import { ReminderJobService } from './reminder.service';

describe('ReminderJobService with injected NotificationChannel[] (DIP)', () => {
  const sampleRow = {
    id: 10,
    code: 'LH-00010',
    startAt: new Date('2026-12-26T10:00:00+07:00'),
    fullName: 'Lan Phương',
    phone: '0901234567',
    email: 'lan@example.com',
  };

  it('dispatches through enabled mock channels and logs delivery', async () => {
    const sent: NotificationMessage[] = [];
    const logged: string[] = [];
    const mockChannel: NotificationChannel = {
      describe: () => 'mock-sms',
      canSend: () => true,
      send: async (msg) => {
        sent.push(msg);
      },
    };
    const disabledChannel: NotificationChannel = {
      describe: () => 'disabled',
      canSend: () => false,
      send: async () => {
        throw new Error('should not be called');
      },
    };
    const query = jest.fn().mockResolvedValueOnce([[sampleRow], 1]);
    const job = new ReminderJobService(
      { query } as any,
      { reminderHours: 24, cancelLockHours: 2, salonName: 'Atelier', depositHoldHours: 24 } as any,
      { log: async (...args: unknown[]) => logged.push(String(args[4])) } as any,
      [disabledChannel, mockChannel],
    );

    const count = await job.sendReminders(new Date('2026-12-26T08:00:00+07:00'));
    expect(count).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0].appointmentCode).toBe('LH-00010');
    expect(logged[0]).toContain('qua mock-sms');
  });

  it('releases remindedAt when all eligible channels fail', async () => {
    const failing: NotificationChannel = {
      describe: () => 'mock-fail',
      canSend: () => true,
      send: async () => {
        throw new Error('network down');
      },
    };
    const query = jest.fn().mockResolvedValueOnce([[sampleRow], 1]).mockResolvedValueOnce([[], 1]);
    const log = jest.fn();
    const job = new ReminderJobService(
      { query } as any,
      { reminderHours: 24, cancelLockHours: 2, salonName: 'Atelier', depositHoldHours: 24 } as any,
      { log } as any,
      [failing],
    );

    await job.sendReminders(new Date('2026-12-26T08:00:00+07:00'));
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[1][0]).toContain('SET "remindedAt" = NULL');
    expect(log).not.toHaveBeenCalled();
  });
});
