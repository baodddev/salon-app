import type { Appointment, Availability, Branch, SalonInfo, Service, Slot, Stylist } from './types';
import type { Language } from './language';

import { PHONE_RE } from '@salon/shared/validation';
export { PHONE_RE };

export type BookingField = 'branch' | 'services' | 'stylist' | 'slot' | 'fullName' | 'phone' | 'consent';

export type AvailabilityState =
  | { kind: 'idle' }
  | { kind: 'loading'; requestId: number }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; data: Availability };

export type SubmissionState =
  | { kind: 'idle' }
  | { kind: 'submitting' }
  | { kind: 'error'; message: string }
  | { kind: 'confirmed'; appointment: Appointment; quotedTotal: number; totalDuration: number };

export interface BookingState {
  branchId: number | null;
  audienceOverride: 'LONG' | 'SHORT' | null;
  serviceIds: number[];
  stylistId: number | null;
  date: string;
  time: string | null;
  slotResetNotice: string | null;
  stylistResetNotice: string | null;
  availability: AvailabilityState;
  availabilityRetryTick: number;
  guest: {
    fullName: string;
    phone: string;
  };
  note: string;
  consent: boolean;
  touched: Partial<Record<BookingField, boolean>>;
  fieldErrors: Partial<Record<BookingField, string>>;
  submission: SubmissionState;
}

export type BookingAction =
  | { type: 'SYNC_DEFAULT_BRANCH'; branchId: number }
  | { type: 'SELECT_BRANCH'; branchId: number; language: Language }
  | { type: 'SET_AUDIENCE'; audience: 'LONG' | 'SHORT' }
  | {
      type: 'TOGGLE_SERVICE';
      serviceId: number;
      currentStylist: Stylist | null;
      language: Language;
    }
  | { type: 'REMOVE_STALE_SERVICE'; serviceId: number }
  | { type: 'SELECT_STYLIST'; stylistId: number | null; language: Language }
  | { type: 'SELECT_DATE'; date: string; language: Language }
  | { type: 'SELECT_TIME'; time: string | null }
  | { type: 'DISMISS_NOTICES' }
  | { type: 'AVAILABILITY_IDLE' }
  | { type: 'AVAILABILITY_LOADING'; requestId: number }
  | {
      type: 'AVAILABILITY_READY';
      requestId: number;
      data: Availability;
      nowMs: number;
      language: Language;
    }
  | { type: 'AVAILABILITY_ERROR'; requestId: number; message: string }
  | { type: 'RETRY_AVAILABILITY' }
  | { type: 'SET_GUEST_FIELD'; field: 'fullName' | 'phone'; value: string; language: Language }
  | { type: 'BLUR_FIELD'; field: BookingField; value?: string; language: Language }
  | { type: 'SET_NOTE'; value: string }
  | { type: 'SET_CONSENT'; checked: boolean; language: Language }
  | { type: 'SET_FIELD_ERRORS'; errors: Partial<Record<BookingField, string>> }
  | { type: 'SUBMIT_START' }
  | { type: 'SUBMIT_ERROR'; message: string }
  | { type: 'SUBMIT_SUCCESS'; appointment: Appointment; quotedTotal: number; totalDuration: number }
  | { type: 'RESET_FOR_NEW_BOOKING'; defaultDate: string };

export function stylistCanDo(stylist: Stylist, serviceIds: number[]): boolean {
  if (!serviceIds.length) return true;
  const skillIds = new Set(stylist.skills.map((skill) => skill.id));
  return serviceIds.every((id) => skillIds.has(id));
}

export function serviceBlockReason(
  serviceId: number,
  pickedIds: number[],
  selectedStylist: Stylist | null,
  branchStylists: Stylist[],
  language: Language,
): string | null {
  if (pickedIds.includes(serviceId) || branchStylists.length === 0) return null;
  if (selectedStylist && !stylistCanDo(selectedStylist, [serviceId])) {
    return language === 'vi'
      ? `${selectedStylist.fullName} không nhận dịch vụ này`
      : `${selectedStylist.fullName} does not offer this service`;
  }
  const combined = [...pickedIds, serviceId];
  if (!branchStylists.some((st) => stylistCanDo(st, combined))) {
    return language === 'vi'
      ? 'Chưa có thợ nào làm cùng lúc với dịch vụ bạn đã chọn'
      : 'No stylist can perform this alongside the selected services';
  }
  return null;
}

export function minutesUntilSlot(dateYmd: string, timeHm: string, nowMs = Date.now()): number {
  return (new Date(`${dateYmd}T${timeHm}:00+07:00`).getTime() - nowMs) / 60000;
}

export function isPastSlot(dateYmd: string, timeHm: string, nowMs = Date.now()): boolean {
  return minutesUntilSlot(dateYmd, timeHm, nowMs) <= 0;
}

export function effectiveSlotAvailable(slot: Slot, dateYmd: string, nowMs = Date.now()): boolean {
  return slot.available && !isPastSlot(dateYmd, slot.time, nowMs);
}

export function computeEndTime(startHm: string | null, durationMinutes: number): string | null {
  if (!startHm || durationMinutes <= 0) return null;
  const parts = startHm.split(':').map(Number);
  if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return null;
  const totalMins = parts[0] * 60 + parts[1] + durationMinutes;
  const hh = Math.floor(totalMins / 60) % 24;
  const mm = totalMins % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function effectiveSlotReason(slot: Slot, dateYmd: string, language: Language, nowMs = Date.now()): string | undefined {
  if (isPastSlot(dateYmd, slot.time, nowMs)) {
    return language === 'vi' ? 'Khung giờ đã qua' : 'Time has passed';
  }
  if (!slot.available) {
    return slot.reason ?? (language === 'vi' ? 'Khung giờ đã kín' : 'Unavailable');
  }
  return undefined;
}

export function normalizePhone(raw: string): string {
  return raw.replace(/[\s.-]/g, '');
}

export function validateSingleField(
  field: 'fullName' | 'phone' | 'consent',
  value: string | boolean,
  language: Language,
): string | undefined {
  if (field === 'fullName') {
    const text = String(value).trim();
    if (!text) return language === 'vi' ? 'Vui lòng nhập họ và tên.' : 'Please enter your full name.';
    if (text.length < 2) return language === 'vi' ? 'Họ và tên cần ít nhất 2 ký tự.' : 'Name must be at least 2 characters.';
    return undefined;
  }
  if (field === 'phone') {
    const digits = normalizePhone(String(value));
    if (!digits) return language === 'vi' ? 'Vui lòng nhập số điện thoại.' : 'Please enter your phone number.';
    if (!PHONE_RE.test(digits)) {
      return language === 'vi'
        ? 'Số điện thoại gồm 10 hoặc 11 chữ số, bắt đầu bằng số 0.'
        : 'Enter 10 or 11 digits starting with 0.';
    }
    return undefined;
  }
  if (!value) {
    return language === 'vi'
      ? 'Vui lòng đồng ý chính sách lưu thông tin trước khi đặt lịch.'
      : 'Please agree to the booking policy before submitting.';
  }
  return undefined;
}

export interface InitialBookingParams {
  branchId: number | null;
  serviceIds: number[];
  stylistId: number | null;
  date: string;
  time: string | null;
}

export function createInitialBookingState(init: InitialBookingParams): BookingState {
  return {
    branchId: init.branchId,
    audienceOverride: null,
    serviceIds: init.serviceIds,
    stylistId: init.stylistId,
    date: init.date,
    time: init.time,
    slotResetNotice: null,
    stylistResetNotice: null,
    availability: { kind: 'idle' },
    availabilityRetryTick: 0,
    guest: { fullName: '', phone: '' },
    note: '',
    consent: false,
    touched: {},
    fieldErrors: {},
    submission: { kind: 'idle' },
  };
}

function clearFieldError(
  errors: Partial<Record<BookingField, string>>,
  field: BookingField,
): Partial<Record<BookingField, string>> {
  if (!errors[field]) return errors;
  const next = { ...errors };
  delete next[field];
  return next;
}

export function bookingReducer(state: BookingState, action: BookingAction): BookingState {
  switch (action.type) {
    case 'SYNC_DEFAULT_BRANCH': {
      if (state.branchId !== null) return state;
      return {
        ...state,
        branchId: action.branchId,
        fieldErrors: clearFieldError(state.fieldErrors, 'branch'),
      };
    }

    case 'SELECT_BRANCH': {
      if (state.branchId === action.branchId) return state;
      const hadTime = state.time;
      return {
        ...state,
        branchId: action.branchId,
        stylistId: null,
        time: null,
        slotResetNotice: hadTime
          ? action.language === 'vi'
            ? `Đã bỏ chọn khung giờ ${hadTime} vì bạn vừa đổi chi nhánh. Vui lòng chọn giờ mới.`
            : `Cleared ${hadTime} because you changed branches. Please pick a new time.`
          : null,
        stylistResetNotice: null,
        availability: { kind: 'idle' },
        fieldErrors: clearFieldError(clearFieldError(state.fieldErrors, 'branch'), 'stylist'),
        submission: state.submission.kind === 'error' ? { kind: 'idle' } : state.submission,
      };
    }

    case 'SET_AUDIENCE':
      return { ...state, audienceOverride: action.audience };

    case 'TOGGLE_SERVICE': {
      const exists = state.serviceIds.includes(action.serviceId);
      const nextServices = exists
        ? state.serviceIds.filter((id) => id !== action.serviceId)
        : [...state.serviceIds, action.serviceId];
      const stylistStillValid = !action.currentStylist || stylistCanDo(action.currentStylist, nextServices);
      const hadTime = state.time;
      return {
        ...state,
        serviceIds: nextServices,
        stylistId: stylistStillValid ? state.stylistId : null,
        stylistResetNotice:
          !stylistStillValid && action.currentStylist
            ? action.language === 'vi'
              ? `${action.currentStylist.fullName} không nhận đủ nhóm dịch vụ mới, nên mục thợ đã chuyển về “Salon tự phân công”.`
              : `${action.currentStylist.fullName} does not cover all selected services, so stylist was reset to salon assignment.`
            : null,
        time: null,
        slotResetNotice: hadTime
          ? action.language === 'vi'
            ? `Thời lượng dịch vụ vừa thay đổi nên khung giờ ${hadTime} đã được đặt lại. Vui lòng chọn giờ mới.`
            : `Services changed, so ${hadTime} was cleared. Please choose a new available time.`
          : null,
        availability: nextServices.length ? state.availability : { kind: 'idle' },
        fieldErrors: clearFieldError(state.fieldErrors, 'services'),
        submission: state.submission.kind === 'error' ? { kind: 'idle' } : state.submission,
      };
    }

    case 'REMOVE_STALE_SERVICE':
      return {
        ...state,
        serviceIds: state.serviceIds.filter((id) => id !== action.serviceId),
        time: null,
        fieldErrors: clearFieldError(state.fieldErrors, 'services'),
      };

    case 'SELECT_STYLIST': {
      if (state.stylistId === action.stylistId) return state;
      const hadTime = state.time;
      return {
        ...state,
        stylistId: action.stylistId,
        time: null,
        stylistResetNotice: null,
        slotResetNotice: hadTime
          ? action.language === 'vi'
            ? `Lịch trống thay đổi theo thợ vừa chọn nên khung giờ ${hadTime} đã được đặt lại.`
            : `Availability depends on the stylist, so ${hadTime} was cleared.`
          : null,
        fieldErrors: clearFieldError(state.fieldErrors, 'stylist'),
        submission: state.submission.kind === 'error' ? { kind: 'idle' } : state.submission,
      };
    }

    case 'SELECT_DATE': {
      if (state.date === action.date) return state;
      const hadTime = state.time;
      return {
        ...state,
        date: action.date,
        time: null,
        slotResetNotice: hadTime
          ? action.language === 'vi'
            ? `Bạn vừa đổi ngày hẹn, vui lòng chọn lại khung giờ trống.`
            : `Date changed. Please select an available time for the new date.`
          : null,
        fieldErrors: clearFieldError(state.fieldErrors, 'slot'),
      };
    }

    case 'SELECT_TIME':
      return {
        ...state,
        time: action.time,
        slotResetNotice: null,
        fieldErrors: clearFieldError(state.fieldErrors, 'slot'),
        submission: state.submission.kind === 'error' ? { kind: 'idle' } : state.submission,
      };

    case 'DISMISS_NOTICES':
      return { ...state, slotResetNotice: null, stylistResetNotice: null };

    case 'AVAILABILITY_IDLE':
      return { ...state, availability: { kind: 'idle' } };

    case 'AVAILABILITY_LOADING':
      return { ...state, availability: { kind: 'loading', requestId: action.requestId } };

    case 'AVAILABILITY_READY': {
      if (state.availability.kind === 'loading' && state.availability.requestId !== action.requestId) {
        return state;
      }
      const chosenTime = state.time;
      const stillValid =
        !chosenTime ||
        action.data.slots.some(
          (slot) => slot.time === chosenTime && effectiveSlotAvailable(slot, state.date, action.nowMs),
        );
      return {
        ...state,
        availability: { kind: 'ready', data: action.data },
        time: stillValid ? chosenTime : null,
        slotResetNotice:
          !stillValid && chosenTime
            ? action.language === 'vi'
              ? `Khung giờ ${chosenTime} không còn trống với lựa chọn hiện tại. Bạn chọn giờ khác nhé.`
              : `The ${chosenTime} slot is no longer available. Please pick another time.`
            : state.slotResetNotice,
      };
    }

    case 'AVAILABILITY_ERROR': {
      if (state.availability.kind === 'loading' && state.availability.requestId !== action.requestId) {
        return state;
      }
      return {
        ...state,
        availability: { kind: 'error', message: action.message },
        time: null,
      };
    }

    case 'RETRY_AVAILABILITY':
      return { ...state, availabilityRetryTick: state.availabilityRetryTick + 1 };

    case 'SET_GUEST_FIELD': {
      const nextGuest = { ...state.guest, [action.field]: action.value };
      const shouldValidate = !!state.touched[action.field] || !!state.fieldErrors[action.field];
      const nextErrors = { ...state.fieldErrors };
      if (shouldValidate) {
        const msg = validateSingleField(action.field, action.value, action.language);
        if (msg) nextErrors[action.field] = msg;
        else delete nextErrors[action.field];
      }
      return {
        ...state,
        guest: nextGuest,
        fieldErrors: nextErrors,
        submission: state.submission.kind === 'error' ? { kind: 'idle' } : state.submission,
      };
    }

    case 'BLUR_FIELD': {
      const touched = { ...state.touched, [action.field]: true };
      const nextErrors = { ...state.fieldErrors };
      if (action.field === 'fullName' || action.field === 'phone') {
        const msg = validateSingleField(action.field, state.guest[action.field], action.language);
        if (msg) nextErrors[action.field] = msg;
        else delete nextErrors[action.field];
      }
      return { ...state, touched, fieldErrors: nextErrors };
    }

    case 'SET_NOTE':
      return { ...state, note: action.value };

    case 'SET_CONSENT': {
      const nextErrors = { ...state.fieldErrors };
      if (action.checked) delete nextErrors.consent;
      else if (state.touched.consent) {
        const msg = validateSingleField('consent', false, action.language);
        if (msg) nextErrors.consent = msg;
      }
      return {
        ...state,
        consent: action.checked,
        touched: { ...state.touched, consent: true },
        fieldErrors: nextErrors,
        submission: state.submission.kind === 'error' ? { kind: 'idle' } : state.submission,
      };
    }

    case 'SET_FIELD_ERRORS':
      return {
        ...state,
        fieldErrors: action.errors,
        touched: {
          ...state.touched,
          branch: true,
          services: true,
          stylist: true,
          slot: true,
          fullName: true,
          phone: true,
          consent: true,
        },
      };

    case 'SUBMIT_START':
      return { ...state, submission: { kind: 'submitting' } };

    case 'SUBMIT_ERROR':
      return { ...state, submission: { kind: 'error', message: action.message } };

    case 'SUBMIT_SUCCESS':
      return {
        ...state,
        submission: {
          kind: 'confirmed',
          appointment: action.appointment,
          quotedTotal: action.quotedTotal,
          totalDuration: action.totalDuration,
        },
      };

    case 'RESET_FOR_NEW_BOOKING':
      return {
        ...createInitialBookingState({
          branchId: state.branchId,
          serviceIds: [],
          stylistId: null,
          date: action.defaultDate,
          time: null,
        }),
        guest: state.guest,
      };

    default: {
      const _exhaustive: never = action;
      return _exhaustive;
    }
  }
}

export interface DerivedBooking {
  branch: Branch | null;
  branchStylists: Stylist[];
  pickedServices: Service[];
  pickedServiceIds: number[];
  staleServiceIds: number[];
  selectedStylist: Stylist | null;
  hasStaleStylist: boolean;
  totalDuration: number;
  totalPrice: number;
  hasPriceFrom: boolean;
  isLastMinute: boolean;
  depositRequired: boolean;
  validSelectedTime: boolean;
  stepDone: {
    services: boolean;
    stylist: boolean;
    slot: boolean;
    contact: boolean;
  };
}

export function deriveBooking(
  state: BookingState,
  deps: {
    branches: Branch[];
    services: Service[];
    allStylists: Stylist[];
    info: SalonInfo | null;
    isCustomer: boolean;
    nowMs?: number;
  },
): DerivedBooking {
  const nowMs = deps.nowMs ?? Date.now();
  const branch = deps.branches.find((b) => b.id === state.branchId) ?? null;
  const branchStylists = branch ? deps.allStylists.filter((st) => st.branchId === branch.id) : [];

  const serviceById = new Map(deps.services.map((s) => [s.id, s]));
  const pickedServices: Service[] = [];
  const staleServiceIds: number[] = [];
  for (const id of state.serviceIds) {
    const found = serviceById.get(id);
    if (found) pickedServices.push(found);
    else staleServiceIds.push(id);
  }
  const pickedServiceIds = pickedServices.map((s) => s.id);

  const selectedStylist = state.stylistId !== null
    ? branchStylists.find((st) => st.id === state.stylistId) ?? null
    : null;
  const hasStaleStylist = state.stylistId !== null && branch !== null && !selectedStylist;

  const availData = state.availability.kind === 'ready' ? state.availability.data : null;
  const totalDuration = availData?.totalDuration ?? pickedServices.reduce((acc, s) => acc + s.durationMinutes, 0);
  const totalPrice = availData?.totalPrice ?? pickedServices.reduce((acc, s) => acc + s.basePrice, 0);
  const hasPriceFrom = pickedServices.some((s) => s.priceFrom);
  const lockHours = deps.info?.cancelLockHours ?? 2;
  const isLastMinute = !!state.time && minutesUntilSlot(state.date, state.time, nowMs) < lockHours * 60;
  const depositRequired = (availData?.depositRequired ?? pickedServices.some((s) => s.depositRequired)) || isLastMinute;

  const validSelectedTime =
    !!state.time &&
    !!availData &&
    availData.slots.some((slot) => slot.time === state.time && effectiveSlotAvailable(slot, state.date, nowMs));

  const guestReady =
    deps.isCustomer ||
    (state.guest.fullName.trim().length >= 2 && PHONE_RE.test(normalizePhone(state.guest.phone)));

  const servicesDone = branch !== null && pickedServiceIds.length > 0 && staleServiceIds.length === 0;

  return {
    branch,
    branchStylists,
    pickedServices,
    pickedServiceIds,
    staleServiceIds,
    selectedStylist,
    hasStaleStylist,
    totalDuration,
    totalPrice,
    hasPriceFrom,
    isLastMinute,
    depositRequired,
    validSelectedTime,
    stepDone: {
      services: servicesDone,
      stylist: servicesDone && !hasStaleStylist,
      slot: servicesDone && validSelectedTime,
      contact: guestReady && state.consent,
    },
  };
}

export function validateBookingForSubmit(
  state: BookingState,
  derived: DerivedBooking,
  isCustomer: boolean,
  language: Language,
): Partial<Record<BookingField, string>> {
  const errors: Partial<Record<BookingField, string>> = {};
  if (!derived.branch) {
    errors.branch = language === 'vi' ? 'Vui lòng chọn chi nhánh muốn ghé.' : 'Please choose a branch.';
  }
  if (derived.staleServiceIds.length > 0) {
    errors.services =
      language === 'vi'
        ? 'Một số dịch vụ không còn phục vụ, bạn hãy bỏ chọn trước khi đặt.'
        : 'Some selected services are no longer available. Please remove them.';
  } else if (derived.pickedServiceIds.length === 0) {
    errors.services =
      language === 'vi' ? 'Vui lòng chọn ít nhất một dịch vụ.' : 'Please select at least one service.';
  }
  if (derived.hasStaleStylist) {
    errors.stylist =
      language === 'vi'
        ? 'Thợ này không làm tại chi nhánh đã chọn. Bạn hãy chọn thợ khác hoặc để salon tự phân công.'
        : 'This stylist is not at the selected branch. Choose another or let the salon assign.';
  }
  if (!derived.validSelectedTime) {
    errors.slot =
      language === 'vi'
        ? 'Vui lòng chọn một khung giờ còn trống.'
        : 'Please pick an available time slot.';
  }
  if (!isCustomer) {
    const nameErr = validateSingleField('fullName', state.guest.fullName, language);
    if (nameErr) errors.fullName = nameErr;
    const phoneErr = validateSingleField('phone', state.guest.phone, language);
    if (phoneErr) errors.phone = phoneErr;
  }
  const consentErr = validateSingleField('consent', state.consent, language);
  if (consentErr) errors.consent = consentErr;
  return errors;
}
