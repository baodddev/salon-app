import { KeyboardEvent, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@salon/shared/api';
import { useAuth } from '@salon/shared/auth';
import { shortDay, todayVN } from '@salon/shared/format';
import { useLanguage } from '../lib/language';
import { customerError } from '../lib/errors';
import {
  effectiveSlotAvailable,
  effectiveSlotReason,
  type AvailabilityState,
} from '../lib/booking-machine';
import type { Availability } from '../lib/types';

interface Props {
  serviceIds: number[];
  stylistId: number | null;
  branchId?: number | null;
  date: string;
  time: string | null;
  onDateChange: (d: string) => void;
  onTimeChange: (t: string | null) => void;
  onAvailability?: (a: Availability | null) => void;
  /** Chế độ điều khiển từ Booking state machine (tránh double-fetch). */
  controlledAvailability?: AvailabilityState;
  onRetry?: () => void;
  days?: number;
  excludeAppointmentId?: number;
  idPrefix?: string;
}

/** Dải 14 ngày + lưới khung giờ trống thực tế từ GET /appointments/availability. */
export default function SlotPicker({
  serviceIds,
  stylistId,
  branchId,
  date,
  time,
  onDateChange,
  onTimeChange,
  onAvailability,
  controlledAvailability,
  onRetry,
  days = 14,
  excludeAppointmentId,
  idPrefix = 'slot',
}: Props) {
  const { language, t } = useLanguage();
  const isControlled = controlledAvailability !== undefined;

  const [selfState, setSelfState] = useState<AvailabilityState>({ kind: 'idle' });
  const [retryTick, setRetryTick] = useState(0);
  const reqIdRef = useRef(0);
  const key = serviceIds.join(',');

  useEffect(() => {
    if (isControlled) return;
    if (!serviceIds.length) {
      setSelfState({ kind: 'idle' });
      onAvailability?.(null);
      return;
    }
    const reqId = ++reqIdRef.current;
    let alive = true;
    setSelfState({ kind: 'loading', requestId: reqId });
    onAvailability?.(null);

    api<Availability>('/appointments/availability', {
      query: {
        date,
        serviceIds: key,
        stylistId: stylistId ?? undefined,
        branchId: branchId ?? undefined,
        excludeAppointmentId,
      },
    })
      .then((data) => {
        if (!alive || reqId !== reqIdRef.current) return;
        setSelfState({ kind: 'ready', data });
        onAvailability?.(data);
        const nowMs = Date.now();
        if (time && !data.slots.some((s) => s.time === time && effectiveSlotAvailable(s, date, nowMs))) {
          onTimeChange(null);
        }
      })
      .catch((e: ApiError) => {
        if (!alive || reqId !== reqIdRef.current) return;
        setSelfState({ kind: 'error', message: customerError(e, language) });
        onAvailability?.(null);
      });

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isControlled, date, key, stylistId, branchId, excludeAppointmentId, language, retryTick]);

  const availState = isControlled ? controlledAvailability : selfState;
  const handleRetry = isControlled ? onRetry : () => setRetryTick((n) => n + 1);

  const stripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = stripRef.current;
    const el = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (strip && el) {
      strip.scrollTo({ left: Math.max(0, el.offsetLeft - strip.offsetLeft - 12), behavior: 'smooth' });
    }
  }, [date]);

  const dayList = Array.from({ length: days }, (_, i) => todayVN(i));
  const currentDayIdx = dayList.indexOf(date);
  const nextAvailableDate = currentDayIdx >= 0 && currentDayIdx + 1 < dayList.length ? dayList[currentDayIdx + 1] : null;
  const nowMs = Date.now();
  const availData = availState.kind === 'ready' ? availState.data : null;
  const freeCount = availData
    ? availData.slots.filter((s) => effectiveSlotAvailable(s, date, nowMs)).length
    : 0;

  const vi = language === 'vi';
  const slotGroups = availData
    ? (
        [
          {
            key: 'morning',
            label: vi ? 'Sáng' : 'Morning',
            slots: availData.slots.filter((s) => Number(s.time.slice(0, 2)) < 12),
          },
          {
            key: 'afternoon',
            label: vi ? 'Chiều' : 'Afternoon',
            slots: availData.slots.filter((s) => {
              const h = Number(s.time.slice(0, 2));
              return h >= 12 && h < 17;
            }),
          },
          {
            key: 'evening',
            label: vi ? 'Tối' : 'Evening',
            slots: availData.slots.filter((s) => Number(s.time.slice(0, 2)) >= 17),
          },
        ] as const
      ).filter((g) => g.slots.length > 0)
    : [];

  return (
    <div className="stack-md">
      <div className="date-strip" ref={stripRef} role="group" aria-label={t('text091')}>
        {dayList.map((d, i) => {
          const [dow, dm] = shortDay(d).split(' ');
          const on = d === date;
          const dateObj = new Date(`${d}T12:00:00+07:00`);
          return (
            <button
              key={d}
              type="button"
              className="date-pill"
              aria-pressed={on}
              aria-label={`${i === 0 ? t('text092') : ''}${
                language === 'vi'
                  ? shortDay(d)
                  : new Intl.DateTimeFormat('en', {
                      weekday: 'long',
                      day: 'numeric',
                      month: 'long',
                      timeZone: 'Asia/Ho_Chi_Minh',
                    }).format(dateObj)
              }`}
              onClick={() => {
                onDateChange(d);
                if (!isControlled) onTimeChange(null);
              }}
            >
              <span className="date-pill__dow">
                {i === 0
                  ? t('text008')
                  : language === 'vi'
                    ? dow
                    : new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(dateObj)}
              </span>
              <span className="date-pill__num">{dm.slice(0, 2)}</span>
              <span className="date-pill__month">
                {language === 'vi'
                  ? `Th${Number(dm.slice(3))}`
                  : new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(dateObj)}
              </span>
            </button>
          );
        })}
      </div>

      {branchId === null ? (
        <p className="muted text-sm">
          {vi ? 'Chọn chi nhánh ở trên để xem khung giờ trống.' : 'Choose a branch above to see open times.'}
        </p>
      ) : !serviceIds.length ? (
        <p className="muted text-sm">{t('text093')}</p>
      ) : availState.kind === 'loading' ? (
        <div className="stack-sm" aria-busy="true" aria-label={t('text095')}>
          <p className="muted text-xs">{t('text095')}</p>
          <div className="slot-grid">
            {Array.from({ length: 12 }, (_, idx) => (
              <div key={idx} className="skeleton-box skeleton-box--slot" aria-hidden="true" />
            ))}
          </div>
        </div>
      ) : availState.kind === 'error' ? (
        <div className="alert alert--bad" role="alert">
          <span>{availState.message}</span>
          {handleRetry && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleRetry}>
              {vi ? 'Thử lại' : 'Try again'}
            </button>
          )}
        </div>
      ) : availData ? (
        <>
          {freeCount > 0 && (
            <p className="text-xs muted tabular">
              {vi
                ? `Còn ${freeCount} khung giờ trống trong ngày này.`
                : `${freeCount} open ${freeCount === 1 ? 'slot' : 'slots'} available on this date.`}
            </p>
          )}

          {freeCount === 0 && (
            <div className="stack-sm">
              <div className="alert alert--warn" role="status">
                <span>{t('text096')}</span>
                {nextAvailableDate && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      onDateChange(nextAvailableDate);
                      if (!isControlled) onTimeChange(null);
                    }}
                  >
                    {vi ? `Xem ${shortDay(nextAvailableDate)}` : 'Try next day'}
                  </button>
                )}
              </div>
              {branchId && serviceIds.length > 0 && (
                <WaitlistInlineForm
                  branchId={branchId}
                  desiredDate={date}
                  serviceIds={serviceIds}
                  stylistId={stylistId}
                />
              )}
            </div>
          )}

          <div
            className="slot-groups"
            role="group"
            aria-label={
              vi
                ? `Khung giờ ngày ${shortDay(date)}`
                : `Times for ${new Intl.DateTimeFormat('en', {
                    dateStyle: 'long',
                    timeZone: 'Asia/Ho_Chi_Minh',
                  }).format(new Date(`${date}T12:00:00+07:00`))}`
            }
            id={`${idPrefix}-grid`}
          >
            {slotGroups.map((group) => {
              const groupOpen = group.slots.filter((s) => effectiveSlotAvailable(s, date, nowMs)).length;
              return (
                <div key={group.key} className="slot-group">
                  <div className="slot-group__head">
                    <span className="slot-group__label">{group.label}</span>
                    <span className="text-xs muted tabular">
                      {groupOpen > 0
                        ? vi
                          ? `${groupOpen} giờ trống`
                          : `${groupOpen} open`
                        : vi
                          ? 'Hết giờ trống'
                          : 'Full'}
                    </span>
                  </div>
                  <div className="slot-grid">
                    {group.slots.map((s) => {
                      const available = effectiveSlotAvailable(s, date, nowMs);
                      const reason = effectiveSlotReason(s, date, language, nowMs);
                      const on = available && s.time === time;
                      return (
                        <button
                          key={s.time}
                          type="button"
                          className="slot"
                          aria-pressed={on}
                          disabled={!available}
                          title={available ? undefined : reason}
                          aria-label={
                            available
                              ? `${s.time} — ${t('text094')}`
                              : `${s.time} — ${reason ?? (vi ? 'không khả dụng' : 'unavailable')}`
                          }
                          onClick={() => onTimeChange(on ? null : s.time)}
                        >
                          {s.time}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="slot-legend" aria-hidden="true">
            <span className="slot-legend__item">
              <span className="slot-legend__swatch" /> {t('text097')}
            </span>
            <span className="slot-legend__item">
              <span className="slot-legend__swatch slot-legend__swatch--selected" /> {t('text098')}
            </span>
            <span className="slot-legend__item">
              <span className="slot-legend__swatch slot-legend__swatch--off" /> {t('text099')}
            </span>
          </div>
          <p className="text-xs muted">{t('text100')}</p>
        </>
      ) : null}
    </div>
  );
}

function WaitlistInlineForm({
  branchId,
  desiredDate,
  serviceIds,
  stylistId,
}: {
  branchId: number;
  desiredDate: string;
  serviceIds: number[];
  stylistId: number | null;
}) {
  const { language } = useLanguage();
  const { user } = useAuth();
  const vi = language === 'vi';
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(user?.role === 'CUSTOMER' ? (user.name ?? '') : '');
  const [phone, setPhone] = useState('');
  const [preferredTime, setPreferredTime] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    setDone(false);
    setErr(null);
  }, [desiredDate]);

  if (done) {
    return (
      <div className="alert alert--ok" role="status">
        {vi
          ? `Đã ghi nhận bạn vào danh sách chờ ngày ${shortDay(desiredDate)}. Khi có lịch hủy phù hợp, salon sẽ ưu tiên liên hệ.`
          : `You are on the waitlist for ${desiredDate}. We will contact you as soon as a slot opens.`}
      </div>
    );
  }

  if (!open) {
    return (
      <div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}>
          {vi ? 'Đăng ký danh sách chờ ngày này' : 'Join waitlist for this date'}
        </button>
      </div>
    );
  }

  async function submit() {
    if (busy) return;
    if (!name.trim() || !phone.trim()) {
      setErr(vi ? 'Vui lòng nhập họ tên và số điện thoại.' : 'Please enter your name and phone number.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await api('/waitlist', {
        body: {
          branchId,
          desiredDate,
          serviceIds,
          stylistId: stylistId ?? undefined,
          name: name.trim(),
          phone: phone.trim(),
          preferredTime: preferredTime || undefined,
          note: note.trim() || undefined,
        },
      });
      setDone(true);
    } catch (error) {
      setErr(customerError(error, language));
    } finally {
      setBusy(false);
    }
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      void submit();
    }
  }

  return (
    <div
      className="surface-panel stack-sm"
      role="region"
      aria-label={vi ? `Danh sách chờ ngày ${shortDay(desiredDate)}` : `Waitlist for ${desiredDate}`}
      onKeyDown={handleKeyDown}
    >
      <strong className="text-sm">{vi ? `Danh sách chờ ngày ${shortDay(desiredDate)}` : `Waitlist for ${desiredDate}`}</strong>
      <div className="form-grid-2">
        <label className="field">
          <span className="field__label">{vi ? 'Họ tên' : 'Full name'}</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span className="field__label">{vi ? 'Số điện thoại' : 'Phone number'}</span>
          <input className="input" type="tel" inputMode="tel" placeholder="09xx xxx xxx" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label className="field">
          <span className="field__label">{vi ? 'Giờ ưu tiên (tùy chọn)' : 'Preferred time (optional)'}</span>
          <input className="input" type="time" value={preferredTime} onChange={(e) => setPreferredTime(e.target.value)} />
        </label>
        <label className="field">
          <span className="field__label">{vi ? 'Ghi chú (tùy chọn)' : 'Note (optional)'}</span>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      </div>
      {err && <p className="field__error" role="alert">{err}</p>}
      <div className="cluster">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void submit()}>
          {busy ? (vi ? 'Đang gửi…' : 'Submitting…') : vi ? 'Gửi đăng ký' : 'Join waitlist'}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(false)}>
          {vi ? 'Hủy' : 'Cancel'}
        </button>
      </div>
    </div>
  );
}
