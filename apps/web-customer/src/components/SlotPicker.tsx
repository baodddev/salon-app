import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@salon/shared/api';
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
    if (strip && el) strip.scrollLeft = el.offsetLeft - strip.offsetLeft - 8;
  }, [date]);

  const dayList = Array.from({ length: days }, (_, i) => todayVN(i));
  const nowMs = Date.now();
  const availData = availState.kind === 'ready' ? availState.data : null;
  const freeCount = availData
    ? availData.slots.filter((s) => effectiveSlotAvailable(s, date, nowMs)).length
    : 0;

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

      {!serviceIds.length ? (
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
              {language === 'vi' ? 'Thử lại' : 'Try again'}
            </button>
          )}
        </div>
      ) : availData ? (
        <>
          <div
            className="slot-grid"
            role="group"
            aria-label={
              language === 'vi'
                ? `Khung giờ ngày ${shortDay(date)}`
                : `Times for ${new Intl.DateTimeFormat('en', {
                    dateStyle: 'long',
                    timeZone: 'Asia/Ho_Chi_Minh',
                  }).format(new Date(`${date}T12:00:00+07:00`))}`
            }
            id={`${idPrefix}-grid`}
          >
            {availData.slots.map((s) => {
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
                      : `${s.time} — ${reason ?? (language === 'vi' ? 'không khả dụng' : 'unavailable')}`
                  }
                  onClick={() => onTimeChange(on ? null : s.time)}
                >
                  {s.time}
                </button>
              );
            })}
          </div>
          {freeCount === 0 && (
            <div className="alert alert--warn" role="status">
              {t('text096')}
            </div>
          )}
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
