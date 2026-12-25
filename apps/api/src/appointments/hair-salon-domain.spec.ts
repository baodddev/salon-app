import { AvailabilityEngine } from './availability.engine';
import { materialQuantityForHair } from '../inventory/hair-bom';
import { HairLength, HairThickness } from '../common/enums';
import { vnDateTime } from '../common/time';

describe('Hair-salon core domain (Step A)', () => {
  describe('Processing-time gap interleaving', () => {
    const baseDate = '2026-12-27';
    const dyeService = {
      id: 1,
      name: 'Nhuộm phủ bóng',
      durationMinutes: 120,
      processingStartMin: 30,
      processingDurationMin: 60,
      needsAssistant: false,
      assistantMinutes: 0,
      bookable: true,
      equipmentKind: 'GHE',
    };
    const cutService = {
      id: 2,
      name: 'Cắt tạo kiểu',
      durationMinutes: 45,
      needsAssistant: false,
      assistantMinutes: 0,
      bookable: true,
      equipmentKind: 'GHE',
    };

    it('emits processingStart and processingEnd on PlannedItem', () => {
      const engine = new AvailabilityEngine({
        date: baseDate,
        services: [dyeService],
        stylists: [{ id: 1, name: 'Minh', active: true, skillIds: [1, 2], shifts: [{ start: 480, end: 1200 }], busy: [] }],
        assistants: [],
        equipment: { GHE: { name: 'Ghế cắt tóc', units: 2, busy: [] } },
        openTime: '08:00',
        closeTime: '20:00',
        slotMinutes: 30,
        now: vnDateTime(baseDate, '07:00'),
      });
      const res = engine.check('10:00');
      expect(res.available).toBe(true);
      expect(res.plan![0].processingStart).toEqual(vnDateTime(baseDate, '10:30'));
      expect(res.plan![0].processingEnd).toEqual(vnDateTime(baseDate, '11:30'));
    });

    it('allows double-booking a haircut during stylist dye processing window when another chair is free', () => {
      // Stylist is only actively busy 10:00-10:30 and 11:30-12:00 (dye processing 10:30-11:30 is free)
      const engine = new AvailabilityEngine({
        date: baseDate,
        services: [cutService],
        stylists: [{
          id: 1,
          name: 'Minh',
          active: true,
          skillIds: [1, 2],
          shifts: [{ start: 480, end: 1200 }],
          busy: [
            { start: vnDateTime(baseDate, '10:00'), end: vnDateTime(baseDate, '10:30') },
            { start: vnDateTime(baseDate, '11:30'), end: vnDateTime(baseDate, '12:00') },
          ],
        }],
        assistants: [],
        equipment: {
          GHE: {
            name: 'Ghế cắt tóc',
            units: 2,
            busy: [{ start: vnDateTime(baseDate, '10:00'), end: vnDateTime(baseDate, '12:00') }],
          },
        },
        openTime: '08:00',
        closeTime: '20:00',
        slotMinutes: 15,
        now: vnDateTime(baseDate, '07:00'),
      });

      expect(engine.check('10:30').available).toBe(true);
      // Still blocks if overlapping the final active styling/rinse phase (11:30-12:00)
      expect(engine.check('11:00').available).toBe(false);
    });

    it('still blocks interleaving when only 1 chair exists because dye customer stays seated', () => {
      const engine = new AvailabilityEngine({
        date: baseDate,
        services: [cutService],
        stylists: [{
          id: 1,
          name: 'Minh',
          active: true,
          skillIds: [1, 2],
          shifts: [{ start: 480, end: 1200 }],
          busy: [
            { start: vnDateTime(baseDate, '10:00'), end: vnDateTime(baseDate, '10:30') },
            { start: vnDateTime(baseDate, '11:30'), end: vnDateTime(baseDate, '12:00') },
          ],
        }],
        assistants: [],
        equipment: {
          GHE: {
            name: 'Ghế cắt tóc',
            units: 1,
            busy: [{ start: vnDateTime(baseDate, '10:00'), end: vnDateTime(baseDate, '12:00') }],
          },
        },
        openTime: '08:00',
        closeTime: '20:00',
        slotMinutes: 30,
        now: vnDateTime(baseDate, '07:00'),
      });
      const res = engine.check('10:30');
      expect(res.available).toBe(false);
      expect(res.rule).toBe('BR-14');
    });
  });

  describe('Dynamic BOM scaling by hair length and thickness', () => {
    it('keeps non-scaling consumables fixed', () => {
      expect(materialQuantityForHair(2, false, HairLength.EXTRA_LONG, HairThickness.THICK)).toBe(2);
    });

    it('scales chemical quantities up for long/thick hair and down for short/thin hair', () => {
      expect(materialQuantityForHair(10, true, HairLength.MEDIUM, HairThickness.NORMAL)).toBe(10);
      expect(materialQuantityForHair(10, true, HairLength.LONG, HairThickness.THICK)).toBe(21); // ceil(10 * 1.5 * 1.35)
      expect(materialQuantityForHair(10, true, HairLength.EXTRA_LONG, HairThickness.NORMAL)).toBe(20);
      expect(materialQuantityForHair(10, true, HairLength.SHORT, HairThickness.THIN)).toBe(7); // ceil(10 * 0.75 * 0.85)
    });
  });
});
