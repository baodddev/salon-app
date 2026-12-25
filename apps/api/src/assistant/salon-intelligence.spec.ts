import { detectStaffAnomalies, forecastStockDepletion } from './salon-intelligence';
import { buildHairMemorySummary } from './customer/customer-hair-memory';
import { parseCommand } from './assistant.engine';
import { HairLength, HairThickness } from '../common/enums';

describe('Salon AI Intelligence (Step E)', () => {
  describe('forecastStockDepletion', () => {
    it('classifies items by remaining days based on 30-day burn rate', () => {
      const res = forecastStockDepletion([
        { productId: 1, sku: 'T1', name: 'Thuốc 6.1', unit: 'tuýp', stock: 5, minStock: 3, usedLast30Days: 30 }, // 1/day -> 5d CRITICAL
        { productId: 2, sku: 'O1', name: 'Oxy 6%', unit: 'chai', stock: 12, minStock: 2, usedLast30Days: 30 }, // 1/day -> 12d WARNING
        { productId: 3, sku: 'S1', name: 'Dầu gội', unit: 'chai', stock: 40, minStock: 5, usedLast30Days: 15 }, // 0.5/day -> 80d OK
      ]);
      expect(res.map((r) => [r.sku, r.risk, r.daysRemaining])).toEqual([
        ['T1', 'CRITICAL', 5],
        ['O1', 'WARNING', 12],
        ['S1', 'OK', 80],
      ]);
    });
  });

  describe('detectStaffAnomalies', () => {
    it('flags high cancellation rate, complaints, and repeated warranty rework', () => {
      const alerts = detectStaffAnomalies([
        { employeeId: 1, code: 'ST-001', fullName: 'An', totalAppointments: 10, cancelledCount: 5, noShowCount: 0, complaintCount: 2, warrantyReworkCount: 0 },
        { employeeId: 2, code: 'ST-002', fullName: 'Bình', totalAppointments: 20, cancelledCount: 1, noShowCount: 0, complaintCount: 0, warrantyReworkCount: 3 },
        { employeeId: 3, code: 'ST-003', fullName: 'Chi', totalAppointments: 20, cancelledCount: 1, noShowCount: 0, complaintCount: 0, warrantyReworkCount: 0 },
      ]);
      expect(alerts).toHaveLength(2);
      expect(alerts[0].severity).toBe('HIGH');
      expect(alerts.map((a) => a.code).sort()).toEqual(['ST-001', 'ST-002']);
    });
  });

  describe('buildHairMemorySummary', () => {
    it('formats latest hair formula safely including allergy warnings', () => {
      const summary = buildHairMemorySummary([
        {
          recordedAt: new Date('2026-11-10T03:00:00Z'),
          hairLength: HairLength.LONG,
          hairThickness: HairThickness.THICK,
          baseLevel: '6N',
          bleachCount: 1,
          targetShade: 'Nâu lạnh 6.1',
          allergyNote: 'Nhạy cảm oxy 9%',
          nextTouchUpWeeks: 6,
        },
      ], 'vi');
      expect(summary).not.toBeNull();
      expect(summary!.textForPrompt).toContain('Nâu lạnh 6.1');
      expect(summary!.textForPrompt).toContain('Nhạy cảm oxy 9%');
      expect(summary!.card.rows.some((r) => r.tone === 'bad')).toBe(true);
    });
  });

  describe('StaffAssistant slash commands', () => {
    it('routes /du-bao-kho and /bat-thuong to the right intents', () => {
      expect(parseCommand('/du-bao-kho', '2026-12-26').intent).toBe('STOCK_FORECAST');
      expect(parseCommand('/bat-thuong', '2026-12-26').intent).toBe('ANOMALY_ALERTS');
      expect(parseCommand('khi nào hết thuốc nhuộm', '2026-12-26').intent).toBe('STOCK_FORECAST');
    });
  });
});
