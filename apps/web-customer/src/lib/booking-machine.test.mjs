import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

// Tests pure Booking state machine transitions via TypeScript transpile or Node strip-types
import {
  bookingReducer,
  computeEndTime,
  createInitialBookingState,
  deriveBooking,
  effectiveSlotAvailable,
  isPastSlot,
  validateBookingForSubmit,
} from './booking-machine.ts';

const BRANCH_1 = { id: 1, name: 'Atelier Quận 1', address: '12 Nguyễn Huệ', openTime: '08:00', closeTime: '20:00' };
const BRANCH_2 = { id: 2, name: 'Atelier Thảo Điền', address: '45 Nguyễn Văn Hưởng', openTime: '09:00', closeTime: '21:00' };

const SVC_CUT = {
  id: 1,
  code: 'CUT',
  name: 'Cắt tóc nữ',
  category: 'CẮT',
  audience: 'LONG',
  basePrice: 250000,
  priceFrom: false,
  durationMinutes: 45,
  description: null,
  status: 'ACTIVE',
  depositRequired: false,
};

const SVC_COLOR = {
  id: 2,
  code: 'COL',
  name: 'Nhuộm phủ bóng',
  category: 'MÀU',
  audience: 'LONG',
  basePrice: 900000,
  priceFrom: true,
  durationMinutes: 120,
  description: null,
  status: 'ACTIVE',
  depositRequired: true,
};

const STYLIST_A = {
  id: 10,
  fullName: 'Minh Khôi',
  level: 'Master',
  bio: null,
  branchId: 1,
  skills: [{ id: 1, name: 'Cắt tóc nữ', category: 'CẮT' }],
};

const STYLIST_B = {
  id: 11,
  fullName: 'Lan Anh',
  level: 'Senior',
  bio: null,
  branchId: 1,
  skills: [
    { id: 1, name: 'Cắt tóc nữ', category: 'CẮT' },
    { id: 2, name: 'Nhuộm phủ bóng', category: 'MÀU' },
  ],
};

const INFO = {
  name: 'Atelier',
  openTime: '08:00',
  closeTime: '20:00',
  hotline: '02838221111',
  address: '12 Nguyễn Huệ',
  cancelLockHours: 2,
  graceMinutes: 15,
  depositRate: 0.2,
  depositMinAmount: 100000,
};

const FUTURE_DATE = '2099-05-10';
const NOW_MS = new Date('2099-05-09T10:00:00+07:00').getTime();

describe('booking-machine', () => {
  it('updates total duration and total price live when adding and removing services', () => {
    let state = createInitialBookingState({
      branchId: 1,
      serviceIds: [1],
      stylistId: null,
      date: FUTURE_DATE,
      time: null,
    });
    let derived = deriveBooking(state, {
      branches: [BRANCH_1, BRANCH_2],
      services: [SVC_CUT, SVC_COLOR],
      allStylists: [STYLIST_A, STYLIST_B],
      info: INFO,
      isCustomer: false,
      nowMs: NOW_MS,
    });
    assert.equal(derived.totalDuration, 45);
    assert.equal(derived.totalPrice, 250000);
    assert.equal(derived.depositRequired, false);

    state = bookingReducer(state, {
      type: 'TOGGLE_SERVICE',
      serviceId: 2,
      currentStylist: null,
      language: 'vi',
    });
    derived = deriveBooking(state, {
      branches: [BRANCH_1, BRANCH_2],
      services: [SVC_CUT, SVC_COLOR],
      allStylists: [STYLIST_A, STYLIST_B],
      info: INFO,
      isCustomer: false,
      nowMs: NOW_MS,
    });
    assert.equal(derived.totalDuration, 165);
    assert.equal(derived.totalPrice, 1150000);
    assert.equal(derived.hasPriceFrom, true);
    assert.equal(derived.depositRequired, true);

    state = bookingReducer(state, {
      type: 'TOGGLE_SERVICE',
      serviceId: 2,
      currentStylist: null,
      language: 'vi',
    });
    derived = deriveBooking(state, {
      branches: [BRANCH_1, BRANCH_2],
      services: [SVC_CUT, SVC_COLOR],
      allStylists: [STYLIST_A, STYLIST_B],
      info: INFO,
      isCustomer: false,
      nowMs: NOW_MS,
    });
    assert.equal(derived.totalDuration, 45);
    assert.equal(derived.totalPrice, 250000);
    assert.equal(derived.depositRequired, false);
  });

  it('clears slot and reports reset notice when changing service, stylist, branch, or date', () => {
    let state = createInitialBookingState({
      branchId: 1,
      serviceIds: [1],
      stylistId: 10,
      date: FUTURE_DATE,
      time: '10:00',
    });

    // Adding a service that STYLIST_A cannot do resets both stylist and slot with notices
    state = bookingReducer(state, {
      type: 'TOGGLE_SERVICE',
      serviceId: 2,
      currentStylist: STYLIST_A,
      language: 'vi',
    });
    assert.equal(state.stylistId, null);
    assert.equal(state.time, null);
    assert.ok(state.stylistResetNotice?.includes('Minh Khôi'));
    assert.ok(state.slotResetNotice?.includes('10:00'));

    // Picking time then changing date resets time with notice
    state = bookingReducer(state, { type: 'SELECT_TIME', time: '14:00' });
    assert.equal(state.slotResetNotice, null);
    state = bookingReducer(state, { type: 'SELECT_DATE', date: '2099-05-11', language: 'vi' });
    assert.equal(state.time, null);
    assert.ok(state.slotResetNotice);

    // Picking time then changing branch resets stylist & time
    state = bookingReducer(state, { type: 'SELECT_STYLIST', stylistId: 11, language: 'vi' });
    state = bookingReducer(state, { type: 'SELECT_TIME', time: '15:00' });
    state = bookingReducer(state, { type: 'SELECT_BRANCH', branchId: 2, language: 'vi' });
    assert.equal(state.branchId, 2);
    assert.equal(state.stylistId, null);
    assert.equal(state.time, null);
    assert.ok(state.slotResetNotice?.includes('15:00'));
  });

  it('ignores stale availability responses and invalidates unavailable or past slots', () => {
    let state = createInitialBookingState({
      branchId: 1,
      serviceIds: [1],
      stylistId: null,
      date: '2099-05-09',
      time: '09:00',
    });

    state = bookingReducer(state, { type: 'AVAILABILITY_LOADING', requestId: 2 });
    // Stale response for requestId 1 must be ignored
    state = bookingReducer(state, {
      type: 'AVAILABILITY_READY',
      requestId: 1,
      data: { date: '2099-05-09', totalDuration: 45, totalPrice: 250000, depositRequired: false, slots: [{ time: '09:00', available: true }] },
      nowMs: NOW_MS,
      language: 'vi',
    });
    assert.equal(state.availability.kind, 'loading');

    // Fresh response arrives: 09:00 is in the past relative to NOW_MS (10:00), so it must be cleared
    assert.equal(isPastSlot('2099-05-09', '09:00', NOW_MS), true);
    assert.equal(effectiveSlotAvailable({ time: '09:00', available: true }, '2099-05-09', NOW_MS), false);
    assert.equal(effectiveSlotAvailable({ time: '11:00', available: true }, '2099-05-09', NOW_MS), true);

    state = bookingReducer(state, {
      type: 'AVAILABILITY_READY',
      requestId: 2,
      data: {
        date: '2099-05-09',
        totalDuration: 45,
        totalPrice: 250000,
        depositRequired: false,
        slots: [
          { time: '09:00', available: true },
          { time: '11:00', available: true },
        ],
      },
      nowMs: NOW_MS,
      language: 'vi',
    });
    assert.equal(state.availability.kind, 'ready');
    assert.equal(state.time, null);
    assert.ok(state.slotResetNotice?.includes('09:00'));
  });

  it('validates guest fields inline and retains entered data after submission error', () => {
    let state = createInitialBookingState({
      branchId: 1,
      serviceIds: [1],
      stylistId: 10,
      date: FUTURE_DATE,
      time: '11:00',
    });
    state = bookingReducer(state, {
      type: 'AVAILABILITY_READY',
      requestId: 1,
      data: {
        date: FUTURE_DATE,
        totalDuration: 45,
        totalPrice: 250000,
        depositRequired: false,
        slots: [{ time: '11:00', available: true }],
      },
      nowMs: NOW_MS,
      language: 'vi',
    });
    state = bookingReducer(state, { type: 'SET_GUEST_FIELD', field: 'fullName', value: 'A', language: 'vi' });
    state = bookingReducer(state, { type: 'SET_GUEST_FIELD', field: 'phone', value: '12345', language: 'vi' });
    state = bookingReducer(state, { type: 'SET_NOTE', value: 'Cắt tầng nhẹ' });

    const derived = deriveBooking(state, {
      branches: [BRANCH_1],
      services: [SVC_CUT],
      allStylists: [STYLIST_A],
      info: INFO,
      isCustomer: false,
      nowMs: NOW_MS,
    });
    const errors = validateBookingForSubmit(state, derived, false, 'vi');
    assert.ok(errors.fullName);
    assert.ok(errors.phone);
    assert.ok(errors.consent);

    // Fix fields, simulate API failure: guest input and note must remain intact
    state = bookingReducer(state, { type: 'SET_GUEST_FIELD', field: 'fullName', value: 'Nguyễn Minh Anh', language: 'vi' });
    state = bookingReducer(state, { type: 'SET_GUEST_FIELD', field: 'phone', value: '0901 234 567', language: 'vi' });
    state = bookingReducer(state, { type: 'SET_CONSENT', checked: true, language: 'vi' });
    state = bookingReducer(state, { type: 'SUBMIT_START' });
    state = bookingReducer(state, { type: 'SUBMIT_ERROR', message: 'Lỗi mạng' });

    assert.equal(state.submission.kind, 'error');
    assert.equal(state.guest.fullName, 'Nguyễn Minh Anh');
    assert.equal(state.guest.phone, '0901 234 567');
    assert.equal(state.note, 'Cắt tầng nhẹ');
    assert.equal(state.consent, true);
  });

  it('auto-selects default branch only when none is set and gates stepDone logically', () => {
    let state = createInitialBookingState({
      branchId: null,
      serviceIds: [],
      stylistId: null,
      date: FUTURE_DATE,
      time: null,
    });

    state = bookingReducer(state, { type: 'SYNC_DEFAULT_BRANCH', branchId: 1 });
    assert.equal(state.branchId, 1);
    assert.equal(state.slotResetNotice, null);

    // Must not override an already-selected branch
    state = bookingReducer(state, { type: 'SYNC_DEFAULT_BRANCH', branchId: 2 });
    assert.equal(state.branchId, 1);

    // Stylist step must not appear done before at least one service is picked
    let derived = deriveBooking(state, {
      branches: [BRANCH_1, BRANCH_2],
      services: [SVC_CUT, SVC_COLOR],
      allStylists: [STYLIST_A, STYLIST_B],
      info: INFO,
      isCustomer: false,
      nowMs: NOW_MS,
    });
    assert.equal(derived.stepDone.services, false);
    assert.equal(derived.stepDone.stylist, false);

    state = bookingReducer(state, {
      type: 'TOGGLE_SERVICE',
      serviceId: 1,
      currentStylist: null,
      language: 'vi',
    });
    derived = deriveBooking(state, {
      branches: [BRANCH_1, BRANCH_2],
      services: [SVC_CUT, SVC_COLOR],
      allStylists: [STYLIST_A, STYLIST_B],
      info: INFO,
      isCustomer: false,
      nowMs: NOW_MS,
    });
    assert.equal(derived.stepDone.services, true);
    assert.equal(derived.stepDone.stylist, true);

    assert.equal(computeEndTime('10:15', 45), '11:00');
    assert.equal(computeEndTime('10:30', 120), '12:30');
    assert.equal(computeEndTime(null, 45), null);
  });
});
