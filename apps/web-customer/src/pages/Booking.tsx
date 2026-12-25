import { FormEvent, useEffect, useMemo, useReducer, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { useAuth } from '@salon/shared/auth';
import { shortDay, todayVN, vnd } from '@salon/shared/format';
import StylistPortfolio from '../components/StylistPortfolio';
import SlotPicker from '../components/SlotPicker';
import BookingConfirmation from '../components/BookingConfirmation';
import { translateCatalog, useLanguage } from '../lib/language';
import { customerError } from '../lib/errors';
import { priceText, resolveSalonHotline, useSalonData } from '../lib/salon-data';
import {
  bookingReducer,
  computeEndTime,
  createInitialBookingState,
  deriveBooking,
  normalizePhone,
  serviceBlockReason,
  stylistCanDo,
  validateBookingForSubmit,
  type BookingField,
} from '../lib/booking-machine';
import type { Appointment, Availability } from '../lib/types';

const CATEGORY_VI: Record<string, string> = {
  'CẮT': 'Cắt',
  'GỘI SẤY': 'Gội sấy',
  'MÀU': 'Nhuộm màu',
  'HÓA CHẤT': 'Uốn & duỗi',
  'TẠO KIỂU': 'Tạo kiểu',
  'HAIR SPA': 'Phục hồi',
};

const CATEGORY_EN: Record<string, string> = {
  'CẮT': 'Cut',
  'GỘI SẤY': 'Wash & blow-dry',
  'MÀU': 'Colour',
  'HÓA CHẤT': 'Perm & chemical',
  'TẠO KIỂU': 'Styling',
  'HAIR SPA': 'Hair spa',
};

function formatCategory(cat: string, language: 'vi' | 'en') {
  return language === 'vi' ? CATEGORY_VI[cat] ?? cat : CATEGORY_EN[cat] ?? cat;
}

function parseInitialServices(raw: string | null): number[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map(Number)
    .filter((id) => Number.isInteger(id) && id > 0);
}

function StepCheckIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path
        d="M2.5 7.5L5.5 10.5L11.5 3.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function Booking() {
  const { language, t, translateStored } = useLanguage();
  const vi = language === 'vi';
  const [params] = useSearchParams();
  const { user } = useAuth();
  const isCustomer = user?.role === 'CUSTOMER';
  const { info, branches, services, stylists: allStylists, loading, error: dataError, retry } = useSalonData();

  const initialServices = parseInitialServices(params.get('services') ?? params.get('service'));
  const initialDate =
    params.get('date') && /^\d{4}-\d{2}-\d{2}$/.test(params.get('date')!) ? params.get('date')! : todayVN(1);

  const [state, dispatch] = useReducer(
    bookingReducer,
    {
      branchId: Number(params.get('branch')) || null,
      serviceIds: initialServices,
      stylistId: Number(params.get('stylist')) || null,
      date: initialDate,
      time: params.get('time'),
    },
    createInitialBookingState,
  );

  const availReqIdRef = useRef(0);
  const submittingRef = useRef(false);
  const fullNameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const consentRef = useRef<HTMLInputElement>(null);

  const derived = useMemo(
    () =>
      deriveBooking(state, {
        branches,
        services,
        allStylists,
        info,
        isCustomer,
      }),
    [state, branches, services, allStylists, info, isCustomer],
  );

  // Tự chọn chi nhánh đầu tiên nếu khách vào trực tiếp mà chưa truyền ?branch=
  useEffect(() => {
    if (state.branchId === null && branches.length > 0) {
      dispatch({ type: 'SYNC_DEFAULT_BRANCH', branchId: branches[0].id });
    }
  }, [state.branchId, branches]);

  // Tải khung giờ trống mỗi khi chi nhánh, dịch vụ, thợ hoặc ngày thay đổi (chống race condition bằng requestId).
  const pickedKey = derived.pickedServiceIds.join(',');
  useEffect(() => {
    if (!derived.branch || derived.pickedServiceIds.length === 0 || derived.hasStaleStylist) {
      dispatch({ type: 'AVAILABILITY_IDLE' });
      return;
    }
    const requestId = ++availReqIdRef.current;
    let alive = true;
    dispatch({ type: 'AVAILABILITY_LOADING', requestId });

    api<Availability>('/appointments/availability', {
      query: {
        date: state.date,
        serviceIds: pickedKey,
        stylistId: state.stylistId ?? undefined,
        branchId: derived.branch.id,
      },
    })
      .then((data) => {
        if (!alive || requestId !== availReqIdRef.current) return;
        dispatch({ type: 'AVAILABILITY_READY', requestId, data, nowMs: Date.now(), language });
      })
      .catch((err: unknown) => {
        if (!alive || requestId !== availReqIdRef.current) return;
        dispatch({
          type: 'AVAILABILITY_ERROR',
          requestId,
          message: customerError(err, language),
        });
      });

    return () => {
      alive = false;
    };
  }, [
    derived.branch,
    derived.pickedServiceIds.length,
    derived.hasStaleStylist,
    pickedKey,
    state.stylistId,
    state.date,
    state.availabilityRetryTick,
    language,
  ]);

  const preselectedService = services.find((s) => s.id === initialServices[0]);
  const audience = state.audienceOverride ?? (preselectedService?.audience === 'SHORT' ? 'SHORT' : 'LONG');
  const shownServices = services.filter((s) => s.audience === audience || s.audience === 'ALL');
  const shownServiceIds = useMemo(() => new Set(shownServices.map((s) => s.id)), [shownServices]);
  const hiddenPickedServices = derived.pickedServices.filter((s) => !shownServiceIds.has(s.id));
  const lockH = info?.cancelLockHours ?? 2;
  const hotline = resolveSalonHotline(info, branches);
  const estimatedEndTime = computeEndTime(state.time, derived.totalDuration);

  const activeStep = !derived.stepDone.services
    ? 1
    : !derived.stepDone.stylist
      ? 2
      : !derived.stepDone.slot
        ? 3
        : 4;

  const missingHint = !derived.branch
    ? vi
      ? 'Chọn chi nhánh ở bước 1a để bắt đầu.'
      : 'Choose a branch in step 1a to begin.'
    : derived.pickedServices.length === 0
      ? vi
        ? 'Chọn ít nhất 1 dịch vụ để xem khung giờ trống.'
        : 'Select at least 1 service to view open slots.'
      : !derived.validSelectedTime
        ? vi
          ? 'Chọn 1 khung giờ còn trống ở bước 3.'
          : 'Pick an available time slot in step 3.'
        : !derived.stepDone.contact
          ? vi
            ? isCustomer
              ? 'Đánh dấu đồng ý chính sách ở bước 4 để gửi lịch.'
              : 'Điền họ tên, số điện thoại và đồng ý chính sách ở bước 4.'
            : isCustomer
              ? 'Accept the booking policy in step 4 to submit.'
              : 'Enter your name, phone, and accept the policy in step 4.'
          : null;

  function focusFirstInvalid(errors: Partial<Record<BookingField, string>>) {
    const order: BookingField[] = ['branch', 'services', 'stylist', 'slot', 'fullName', 'phone', 'consent'];
    const first = order.find((k) => errors[k]);
    if (!first) return;
    if (first === 'fullName') {
      fullNameRef.current?.focus();
      return;
    }
    if (first === 'phone') {
      phoneRef.current?.focus();
      return;
    }
    if (first === 'consent') {
      consentRef.current?.focus();
      return;
    }
    const sectionMap: Record<string, string> = {
      branch: 'step-branch',
      services: 'step-services',
      stylist: 'step-stylist',
      slot: 'step-slot',
    };
    const targetId = sectionMap[first];
    if (targetId) {
      document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submittingRef.current || state.submission.kind === 'submitting') return;

    const errors = validateBookingForSubmit(state, derived, isCustomer, language);
    if (Object.keys(errors).length > 0) {
      dispatch({ type: 'SET_FIELD_ERRORS', errors });
      focusFirstInvalid(errors);
      return;
    }

    if (!derived.branch || !state.time) return;

    submittingRef.current = true;
    dispatch({ type: 'SUBMIT_START' });
    try {
      const appt = await api<Appointment>('/appointments', {
        body: {
          date: state.date,
          time: state.time,
          branchId: derived.branch.id,
          serviceIds: derived.pickedServiceIds,
          stylistId: state.stylistId ?? undefined,
          note: state.note.trim() || undefined,
          customer: isCustomer
            ? undefined
            : {
                fullName: state.guest.fullName.trim(),
                phone: normalizePhone(state.guest.phone),
              },
        },
      });
      dispatch({
        type: 'SUBMIT_SUCCESS',
        appointment: appt,
        quotedTotal: derived.totalPrice,
        totalDuration: derived.totalDuration,
      });
      window.scrollTo({ top: 0 });
    } catch (err) {
      dispatch({ type: 'SUBMIT_ERROR', message: customerError(err, language) });
    } finally {
      submittingRef.current = false;
    }
  }

  if (state.submission.kind === 'confirmed') {
    return (
      <div className="container page-shell">
        <BookingConfirmation
          appt={state.submission.appointment}
          hotline={hotline}
          quotedTotal={state.submission.quotedTotal}
          totalDuration={state.submission.totalDuration}
          isMember={isCustomer}
          onAgain={() => dispatch({ type: 'RESET_FOR_NEW_BOOKING', defaultDate: todayVN(1) })}
        />
      </div>
    );
  }

  const isSubmitting = state.submission.kind === 'submitting';
  const formattedSelectedDate = vi
    ? shortDay(state.date)
    : new Intl.DateTimeFormat('en', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        timeZone: 'Asia/Ho_Chi_Minh',
      }).format(new Date(`${state.date}T12:00:00+07:00`));

  return (
    <div className="container page-shell booking-page-pad stack-lg">
      <div className="spread spread--end">
        <div className="stack-xs">
          <h1>{t('text136')}</h1>
          <p className="muted text-sm">
            {isCustomer
              ? vi
                ? `Đặt bằng tài khoản thành viên ${user?.name ?? ''}.`
                : `Booking with your member account (${user?.name ?? ''}).`
              : vi
                ? 'Chọn dịch vụ, thợ và giờ trống trong 4 bước ngắn. Không bắt buộc đăng nhập.'
                : 'Choose services, stylist, and an open time in 4 steps. No sign-in required.'}
          </p>
        </div>
        {!isCustomer && (
          <p className="muted text-sm">
            {t('text137')} <Link to="/dang-nhap?next=/dat-lich">{t('text138')}</Link>
          </p>
        )}
      </div>

      {/* Thanh nhảy nhanh giữa các bước mà không mất dữ liệu đã chọn */}
      <nav aria-label={vi ? 'Các bước đặt lịch' : 'Booking steps'}>
        <ol className="booking-steps">
          <li>
            <a
              href={derived.branch ? '#step-services' : '#step-branch'}
              className="booking-step-link"
              data-done={derived.stepDone.services}
              data-active={activeStep === 1}
              aria-current={activeStep === 1 ? 'step' : undefined}
            >
              <span className="booking-step-num">
                {derived.stepDone.services ? <StepCheckIcon /> : '1'}
              </span>
              <span>{vi ? 'Chi nhánh & dịch vụ' : 'Branch & services'}</span>
            </a>
          </li>
          <li>
            <a
              href="#step-stylist"
              className="booking-step-link"
              data-done={derived.stepDone.stylist}
              data-active={activeStep === 2}
              aria-current={activeStep === 2 ? 'step' : undefined}
            >
              <span className="booking-step-num">
                {derived.stepDone.stylist ? <StepCheckIcon /> : '2'}
              </span>
              <span>{vi ? 'Chọn thợ' : 'Stylist'}</span>
            </a>
          </li>
          <li>
            <a
              href="#step-slot"
              className="booking-step-link"
              data-done={derived.stepDone.slot}
              data-active={activeStep === 3}
              aria-current={activeStep === 3 ? 'step' : undefined}
            >
              <span className="booking-step-num">
                {derived.stepDone.slot ? <StepCheckIcon /> : '3'}
              </span>
              <span>{vi ? 'Ngày & giờ' : 'Date & time'}</span>
            </a>
          </li>
          <li>
            <a
              href="#step-contact"
              className="booking-step-link"
              data-done={derived.stepDone.contact}
              data-active={activeStep === 4}
              aria-current={activeStep === 4 ? 'step' : undefined}
            >
              <span className="booking-step-num">
                {derived.stepDone.contact ? <StepCheckIcon /> : '4'}
              </span>
              <span>{vi ? 'Xác nhận' : 'Details'}</span>
            </a>
          </li>
        </ol>
      </nav>

      {dataError && (
        <div className="alert alert--bad" role="alert">
          <span>{dataError}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={retry}>
            {vi ? 'Thử lại' : 'Try again'}
          </button>
        </div>
      )}

      <form id="booking-form" className="booking-layout" onSubmit={handleSubmit} noValidate>
        <div className="booking-main">
          {/* Bước 1A: Chi nhánh */}
          <section id="step-branch" className="booking-section" aria-labelledby="branch-title">
            <div className="stack-xs">
              <h2 id="branch-title">{vi ? '1a. Chọn chi nhánh' : '1a. Choose a branch'}</h2>
              <p className="muted text-sm">
                {vi ? 'Mỗi chi nhánh có đội ngũ thợ và khung giờ trống riêng.' : 'Each branch has its own stylists and live schedule.'}
              </p>
            </div>

            {derived.selectedStylist && (
              <div className="alert alert--info" role="status">
                <span>
                  {t('text146')} <strong>{derived.selectedStylist.fullName}</strong>.
                </span>
                <button
                  type="button"
                  className="btn-link"
                  onClick={() => dispatch({ type: 'SELECT_STYLIST', stylistId: null, language })}
                >
                  {t('text147')}
                </button>
              </div>
            )}

            {hiddenPickedServices.length > 0 && (
              <div className="selected-chips" aria-label={vi ? 'Dịch vụ đã chọn ở nhóm khác' : 'Selected from other category'}>
                <span className="text-xs muted">
                  {vi ? 'Đã chọn ở nhóm khác:' : 'Selected in other tab:'}
                </span>
                {hiddenPickedServices.map((s) => (
                  <span key={s.id} className="selected-chip">
                    <span>{translateCatalog(s.name, language)}</span>
                    <button
                      type="button"
                      className="selected-chip__remove"
                      aria-label={
                        vi
                          ? `Bỏ chọn ${translateCatalog(s.name, language)}`
                          : `Remove ${translateCatalog(s.name, language)}`
                      }
                      onClick={() =>
                        dispatch({
                          type: 'TOGGLE_SERVICE',
                          serviceId: s.id,
                          currentStylist: derived.selectedStylist,
                          language,
                        })
                      }
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}

            {loading ? (
              <div className="skeleton-grid" aria-busy="true">
                <div className="skeleton-box" />
                <div className="skeleton-box" />
              </div>
            ) : branches.length === 0 ? (
              <div className="alert alert--warn" role="status">
                {vi ? 'Hiện chưa có chi nhánh nào đang nhận lịch.' : 'No branches are currently accepting bookings.'}
              </div>
            ) : (
              <div className="pick-grid">
                {branches.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className="pick"
                    aria-pressed={state.branchId === b.id}
                    onClick={() => dispatch({ type: 'SELECT_BRANCH', branchId: b.id, language })}
                  >
                    <span className="pick__name">{b.name}</span>
                    <span className="pick__meta">{b.address}</span>
                    <span className="pick__meta tabular">
                      {b.openTime} - {b.closeTime}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {state.branchId && !derived.branch && !loading && (
              <div className="alert alert--warn" role="status">
                {vi
                  ? 'Chi nhánh trước đây không còn nhận lịch, bạn hãy chọn chi nhánh khác.'
                  : 'The previous branch is no longer open. Please choose another.'}
              </div>
            )}

            {state.fieldErrors.branch && (
              <p className="field__error" role="alert">
                {state.fieldErrors.branch}
              </p>
            )}
          </section>

          {/* Cảnh báo dịch vụ/thợ cũ từ link đặt lại không còn khả dụng */}
          {!loading &&
            derived.staleServiceIds.map((id) => (
              <div className="alert alert--warn" key={id} role="status">
                <span>
                  {vi ? 'Một dịch vụ từ lịch cũ hiện không còn phục vụ.' : 'A service from your previous booking is no longer offered.'}
                </span>
                <button
                  type="button"
                  className="btn-link"
                  onClick={() => dispatch({ type: 'REMOVE_STALE_SERVICE', serviceId: id })}
                >
                  {vi ? 'Bỏ dịch vụ này' : 'Remove service'}
                </button>
              </div>
            ))}

          {!loading && derived.hasStaleStylist && (
            <div className="alert alert--warn" role="status">
              <span>
                {vi
                  ? 'Thợ từ lịch cũ không làm ở chi nhánh này.'
                  : 'The stylist from your previous booking is not at this branch.'}
              </span>
              <button
                type="button"
                className="btn-link"
                onClick={() => dispatch({ type: 'SELECT_STYLIST', stylistId: null, language })}
              >
                {vi ? 'Chọn thợ khác' : 'Choose another stylist'}
              </button>
            </div>
          )}

          {/* Bước 1B: Dịch vụ */}
          <section id="step-services" className="booking-section" aria-labelledby="b-step1">
            <div className="spread">
              <div className="stack-xs">
                <h2 id="b-step1">{t('text139')}</h2>
                <p className="muted text-sm">{t('text148')}</p>
              </div>
              <div role="group" aria-label={t('text140')} className="segmented segmented--surface">
                <button
                  type="button"
                  aria-pressed={audience === 'LONG'}
                  onClick={() => dispatch({ type: 'SET_AUDIENCE', audience: 'LONG' })}
                >
                  {t('text141')}
                </button>
                <button
                  type="button"
                  aria-pressed={audience === 'SHORT'}
                  onClick={() => dispatch({ type: 'SET_AUDIENCE', audience: 'SHORT' })}
                >
                  {t('text142')}
                </button>
              </div>
            </div>

            {derived.selectedStylist && (
              <div className="alert alert--info" role="status">
                <span>
                  {t('text146')} <strong>{derived.selectedStylist.fullName}</strong>.
                </span>
                <button
                  type="button"
                  className="btn-link"
                  onClick={() => dispatch({ type: 'SELECT_STYLIST', stylistId: null, language })}
                >
                  {t('text147')}
                </button>
              </div>
            )}

            {hiddenPickedServices.length > 0 && (
              <div className="selected-chips" aria-label={vi ? 'Dịch vụ đã chọn ở nhóm khác' : 'Selected from other category'}>
                <span className="text-xs muted">
                  {vi ? 'Đã chọn ở nhóm khác:' : 'Selected in other tab:'}
                </span>
                {hiddenPickedServices.map((s) => (
                  <span key={s.id} className="selected-chip">
                    <span>{translateCatalog(s.name, language)}</span>
                    <button
                      type="button"
                      className="selected-chip__remove"
                      aria-label={
                        vi
                          ? `Bỏ chọn ${translateCatalog(s.name, language)}`
                          : `Remove ${translateCatalog(s.name, language)}`
                      }
                      onClick={() =>
                        dispatch({
                          type: 'TOGGLE_SERVICE',
                          serviceId: s.id,
                          currentStylist: derived.selectedStylist,
                          language,
                        })
                      }
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}

            {loading ? (
              <div className="skeleton-grid" aria-busy="true">
                {Array.from({ length: 6 }, (_, i) => (
                  <div key={i} className="skeleton-box" />
                ))}
              </div>
            ) : shownServices.length === 0 ? (
              <p className="muted text-sm">{vi ? 'Chưa có dịch vụ trong nhóm này.' : 'No services in this group yet.'}</p>
            ) : (
              <div className="pick-grid">
                {shownServices.map((s) => {
                  const isPicked = state.serviceIds.includes(s.id);
                  const blocked = serviceBlockReason(
                    s.id,
                    derived.pickedServiceIds,
                    derived.selectedStylist,
                    derived.branchStylists,
                    language,
                  );
                  const ableCount = derived.branchStylists.filter((st) =>
                    stylistCanDo(st, [...new Set([...derived.pickedServiceIds, s.id])]),
                  ).length;

                  return (
                    <button
                      key={s.id}
                      type="button"
                      className="pick pick--svc"
                      aria-pressed={isPicked}
                      disabled={!!blocked}
                      onClick={() =>
                        dispatch({
                          type: 'TOGGLE_SERVICE',
                          serviceId: s.id,
                          currentStylist: derived.selectedStylist,
                          language,
                        })
                      }
                    >
                      <span className="pick__top">
                        <span className="pick__name">{translateCatalog(s.name, language)}</span>
                        <span className="pick__price">{priceText(s, vnd, language)}</span>
                      </span>
                      <span className="pick__meta tabular">
                        {s.durationMinutes} {t('text144')}
                        {!blocked && !derived.selectedStylist && derived.branchStylists.length > 0 && (
                          <>
                            {', '}
                            {t('bookingAvailable', {
                              p0: ableCount,
                              p1: derived.pickedServiceIds.length && !isPicked ? t('bookingAvailableAll') : '',
                            })}
                          </>
                        )}
                      </span>
                      {blocked && <span className="pick__meta">{blocked}</span>}
                      {s.depositRequired && <span className="pick__warn">{t('text145')}</span>}
                    </button>
                  );
                })}
              </div>
            )}

            {state.fieldErrors.services && (
              <p className="field__error" role="alert">
                {state.fieldErrors.services}
              </p>
            )}
          </section>

          {/* Bước 2: Chọn thợ */}
          <section id="step-stylist" className="booking-section" aria-labelledby="b-step2">
            <div className="stack-xs">
              <h2 id="b-step2">{t('text149')}</h2>
              <p className="muted text-sm">
                {derived.branch
                  ? vi
                    ? 'Bạn có thể để salon sắp thợ rảnh gần nhất hoặc chọn đích danh.'
                    : 'Let the salon assign the earliest available stylist or pick one by name.'
                  : vi
                    ? 'Chọn chi nhánh ở trên để xem danh sách thợ làm việc tại đó.'
                    : 'Choose a branch above to see stylists working there.'}
              </p>
            </div>

            {state.stylistResetNotice && (
              <div className="alert alert--info" role="status">
                <span>{state.stylistResetNotice}</span>
                <button
                  type="button"
                  className="btn-link"
                  onClick={() => dispatch({ type: 'DISMISS_NOTICES' })}
                >
                  {vi ? 'Đã hiểu' : 'Dismiss'}
                </button>
              </div>
            )}

            <div className="pick-grid pick-grid--stylists">
              <button
                type="button"
                className="pick"
                aria-pressed={state.stylistId === null}
                onClick={() => dispatch({ type: 'SELECT_STYLIST', stylistId: null, language })}
              >
                <span className="pick__name">{t('text150')}</span>
                <span className="pick__meta">{t('text151')}</span>
              </button>

              {derived.branchStylists.map((st) => {
                const canPerform = stylistCanDo(st, derived.pickedServiceIds);
                const missing = derived.pickedServices
                  .filter((svc) => !stylistCanDo(st, [svc.id]))
                  .map((svc) => translateCatalog(svc.name, language));
                const specialties = [...new Set(st.skills.map((k) => formatCategory(k.category, language)))].join(', ');

                return (
                  <button
                    key={st.id}
                    type="button"
                    className="pick"
                    aria-pressed={state.stylistId === st.id}
                    disabled={!canPerform}
                    onClick={() => dispatch({ type: 'SELECT_STYLIST', stylistId: st.id, language })}
                  >
                    <span className="pick__name">{st.fullName}</span>
                    <span className="pick__meta">{st.level ?? 'Stylist'}</span>
                    {canPerform ? (
                      specialties && (
                        <span className="pick__meta">
                          {t('text152')}: {specialties}
                        </span>
                      )
                    ) : (
                      <span className="pick__meta">
                        {t('text153')}: {missing.join(', ')}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {state.fieldErrors.stylist && (
              <p className="field__error" role="alert">
                {state.fieldErrors.stylist}
              </p>
            )}

            {derived.selectedStylist && <StylistPortfolio key={derived.selectedStylist.id} id={derived.selectedStylist.id} />}
          </section>

          {/* Bước 3: Ngày & giờ trống */}
          <section id="step-slot" className="booking-section" aria-labelledby="b-step3">
            <div className="stack-xs">
              <h2 id="b-step3">{t('text154')}</h2>
              <p className="muted text-sm">
                {vi
                  ? 'Chỉ các khung giờ đủ thời lượng và còn thợ trống mới có thể chọn.'
                  : 'Only slots with enough time and an open stylist can be selected.'}
              </p>
            </div>

            {state.slotResetNotice && (
              <div className="alert alert--warn" role="status">
                <span>{state.slotResetNotice}</span>
                <button
                  type="button"
                  className="btn-link"
                  onClick={() => dispatch({ type: 'DISMISS_NOTICES' })}
                >
                  {vi ? 'Đã hiểu' : 'Dismiss'}
                </button>
              </div>
            )}

            <SlotPicker
              serviceIds={derived.branch ? derived.pickedServiceIds : []}
              branchId={derived.branch?.id ?? null}
              stylistId={state.stylistId}
              date={state.date}
              time={state.time}
              controlledAvailability={state.availability}
              onRetry={() => dispatch({ type: 'RETRY_AVAILABILITY' })}
              onDateChange={(d) => dispatch({ type: 'SELECT_DATE', date: d, language })}
              onTimeChange={(nextTime) => dispatch({ type: 'SELECT_TIME', time: nextTime })}
              idPrefix="booking"
            />

            {state.fieldErrors.slot && (
              <p className="field__error" role="alert">
                {state.fieldErrors.slot}
              </p>
            )}
          </section>

          {/* Bước 4: Thông tin khách & xác nhận */}
          <section id="step-contact" className="booking-section" aria-labelledby="b-step4">
            <h2 id="b-step4">{t('text155')}</h2>

            {isCustomer ? (
              <p className="muted text-sm">
                {t('text156')} <strong>{user?.name}</strong>.
              </p>
            ) : (
              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="booking-fullname" className="field__label">
                    {t('text069')}
                  </label>
                  <input
                    ref={fullNameRef}
                    id="booking-fullname"
                    className="input"
                    autoComplete="name"
                    placeholder="Nguyễn Minh Anh"
                    value={state.guest.fullName}
                    onChange={(e) =>
                      dispatch({
                        type: 'SET_GUEST_FIELD',
                        field: 'fullName',
                        value: e.target.value,
                        language,
                      })
                    }
                    onBlur={() => dispatch({ type: 'BLUR_FIELD', field: 'fullName', language })}
                    aria-invalid={state.fieldErrors.fullName ? true : undefined}
                    aria-describedby={state.fieldErrors.fullName ? 'booking-fullname-err' : undefined}
                    required
                  />
                  {state.fieldErrors.fullName && (
                    <span id="booking-fullname-err" className="field__error" role="alert">
                      {state.fieldErrors.fullName}
                    </span>
                  )}
                </div>

                <div className="field">
                  <label htmlFor="booking-phone" className="field__label">
                    {t('text074')}
                  </label>
                  <input
                    ref={phoneRef}
                    id="booking-phone"
                    className="input"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="09xx xxx xxx"
                    value={state.guest.phone}
                    onChange={(e) =>
                      dispatch({
                        type: 'SET_GUEST_FIELD',
                        field: 'phone',
                        value: e.target.value,
                        language,
                      })
                    }
                    onBlur={() => dispatch({ type: 'BLUR_FIELD', field: 'phone', language })}
                    aria-invalid={state.fieldErrors.phone ? true : undefined}
                    aria-describedby={state.fieldErrors.phone ? 'booking-phone-err' : undefined}
                    required
                  />
                  {state.fieldErrors.phone && (
                    <span id="booking-phone-err" className="field__error" role="alert">
                      {state.fieldErrors.phone}
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="field">
              <label htmlFor="booking-note" className="field__label">
                {t('text157')}
              </label>
              <textarea
                id="booking-note"
                className="input"
                rows={3}
                placeholder={t('text158')}
                value={state.note}
                onChange={(e) => dispatch({ type: 'SET_NOTE', value: e.target.value })}
              />
            </div>

            <div className="stack-xs">
              <label className="check-row">
                <input
                  ref={consentRef}
                  type="checkbox"
                  checked={state.consent}
                  onChange={(e) =>
                    dispatch({ type: 'SET_CONSENT', checked: e.target.checked, language })
                  }
                  aria-invalid={state.fieldErrors.consent ? true : undefined}
                  aria-describedby={state.fieldErrors.consent ? 'booking-consent-err' : undefined}
                  required
                />
                <span className="muted">
                  {t('text159')}{' '}
                  <Link to="/chinh-sach" target="_blank" rel="noopener">
                    {t('text160')}
                  </Link>
                  ).
                </span>
              </label>
              {state.fieldErrors.consent && (
                <span id="booking-consent-err" className="field__error" role="alert">
                  {state.fieldErrors.consent}
                </span>
              )}
            </div>
          </section>
        </div>

        {/* Cột tóm tắt lịch hẹn bên phải */}
        <aside className="booking-aside" aria-label={t('text161')}>
          <h3>{t('text162')}</h3>

          <div className="summary-list">
            {derived.pickedServices.length > 0 ? (
              derived.pickedServices.map((s) => (
                <div key={s.id} className="summary-row summary-row--service">
                  <span>{translateCatalog(s.name, language)}</span>
                  <span className="summary-row__right">
                    <strong>{priceText(s, vnd, language)}</strong>
                    <button
                      type="button"
                      className="summary-remove"
                      aria-label={
                        vi
                          ? `Bỏ ${translateCatalog(s.name, language)}`
                          : `Remove ${translateCatalog(s.name, language)}`
                      }
                      onClick={() =>
                        dispatch({
                          type: 'TOGGLE_SERVICE',
                          serviceId: s.id,
                          currentStylist: derived.selectedStylist,
                          language,
                        })
                      }
                    >
                      ×
                    </button>
                  </span>
                </div>
              ))
            ) : (
              <p className="muted text-sm">{t('text163')}</p>
            )}
          </div>

          <dl className="summary-meta">
            <div className="summary-row">
              <dt className="muted">{vi ? 'Chi nhánh' : 'Branch'}</dt>
              <dd>{derived.branch?.name ?? (vi ? 'Chưa chọn' : 'Not selected')}</dd>
            </div>
            <div className="summary-row">
              <dt className="muted">{vi ? 'Thợ' : 'Stylist'}</dt>
              <dd>{derived.selectedStylist?.fullName ?? t('text009')}</dd>
            </div>
            <div className="summary-row">
              <dt className="muted">{t('text027')}</dt>
              <dd>
                {formattedSelectedDate}
                {state.time
                  ? estimatedEndTime
                    ? `, ${state.time} – ${estimatedEndTime}`
                    : `, ${state.time}`
                  : `, ${t('text164')}`}
              </dd>
            </div>
            <div className="summary-row">
              <dt className="muted">{t('text165')}</dt>
              <dd>
                {derived.totalDuration} {t('text144')}
              </dd>
            </div>
          </dl>

          <div className="summary-total">
            <span className="text-sm muted">{derived.hasPriceFrom ? t('text166') : t('text167')}</span>
            <span className="summary-total__value">{vnd(derived.totalPrice)}</span>
          </div>

          {derived.pickedServices.length > 0 && derived.depositRequired && (
            <div role="note" className="alert alert--warn">
              <span>
                <strong>{t('text168')}</strong>{' '}
                {derived.isLastMinute &&
                !(state.availability.kind === 'ready' && state.availability.data.depositRequired)
                  ? t('dynamic007', { p0: lockH })
                  : t('text169')}{' '}
                {t('text170')}
              </span>
            </div>
          )}

          {state.submission.kind === 'error' && (
            <div className="alert alert--bad" role="alert">
              <span>{translateStored(state.submission.message)}</span>
            </div>
          )}

          {missingHint && <p className="summary-hint text-xs muted">{missingHint}</p>}

          <button type="submit" className="btn btn-primary btn-lg" disabled={isSubmitting}>
            {isSubmitting ? t('text049') : t('text171')}
          </button>

          <p className="text-xs muted">{t('dynamic008', { p0: lockH })}</p>
        </aside>
      </form>

      {/* Thanh tóm tắt cố định ở đáy màn hình trên mobile */}
      <div className="mobile-booking-bar" aria-label={vi ? 'Tóm tắt nhanh' : 'Quick summary'}>
        <div className="stack-xs">
          <strong className="tabular">{vnd(derived.totalPrice)}</strong>
          <span className="text-xs muted tabular">
            {derived.pickedServices.length > 0
              ? `${derived.totalDuration} ${t('text144')}${
                  state.time ? (estimatedEndTime ? `, ${state.time}–${estimatedEndTime}` : `, ${state.time}`) : ''
                }`
              : vi
                ? 'Chưa chọn dịch vụ'
                : 'No services yet'}
          </span>
        </div>
        {derived.validSelectedTime && derived.stepDone.contact ? (
          <button
            type="submit"
            form="booking-form"
            className="btn btn-primary"
            disabled={isSubmitting}
          >
            {isSubmitting ? t('text049') : vi ? 'Gửi đặt lịch' : 'Confirm'}
          </button>
        ) : (
          <a
            href={
              !derived.branch
                ? '#step-branch'
                : derived.pickedServices.length === 0
                  ? '#step-services'
                  : !derived.validSelectedTime
                    ? '#step-slot'
                    : '#step-contact'
            }
            className="btn btn-primary"
          >
            {!derived.branch
              ? vi
                ? 'Chọn chi nhánh'
                : 'Pick a branch'
              : derived.pickedServices.length === 0
                ? vi
                  ? 'Chọn dịch vụ'
                  : 'Pick services'
                : !derived.validSelectedTime
                  ? vi
                    ? 'Chọn giờ trống'
                    : 'Pick a time'
                  : vi
                    ? 'Điền thông tin'
                    : 'Enter details'}
          </a>
        )}
      </div>
    </div>
  );
}
