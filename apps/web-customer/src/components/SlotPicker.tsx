import { useLanguage } from '../lib/language';
import { customerError } from '../lib/errors';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@salon/shared/api';
import { shortDay, todayVN } from '@salon/shared/format';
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
  days?: number;
  /** Khi đổi giờ: bỏ qua lịch hẹn hiện tại để khung giờ của chính nó hiển thị là trống */
  excludeAppointmentId?: number;
  /** id tiền tố cho aria, tránh trùng khi có nhiều bộ chọn trên một trang */
  idPrefix?: string;
}

/** Dải 14 ngày + lưới khung giờ lấy từ GET /appointments/availability. */
export default function SlotPicker({ serviceIds, stylistId, branchId, date, time, onDateChange, onTimeChange, onAvailability, days = 14, excludeAppointmentId, idPrefix = 'slot' }: Props) {
  const { language, t } = useLanguage();
  const [avail, setAvail] = useState<Availability | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = serviceIds.join(',');

  useEffect(() => {
    if (!serviceIds.length) {
      setAvail(null);
      onAvailability?.(null);
      return;
    }
    let alive = true;
    setAvail(null);
    onAvailability?.(null);
    setLoading(true);
    setError(null);
    api<Availability>('/appointments/availability', { query: { date, serviceIds: key, stylistId: stylistId ?? undefined, branchId: branchId ?? undefined, excludeAppointmentId } })
      .then((a) => {
        if (!alive) return;
        setAvail(a);
        onAvailability?.(a);
        // Bỏ chọn giờ nếu khung giờ không còn trống với lựa chọn mới
        if (time && !a.slots.some((s) => s.time === time && s.available)) onTimeChange(null);
      })
      .catch((e: ApiError) => {
        if (!alive) return;
        setAvail(null);
        onAvailability?.(null);
        setError(customerError(e, language));
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, key, stylistId, branchId, excludeAppointmentId, language]);

  const stripRef = useRef<HTMLDivElement>(null);
  // Đưa ngày đang chọn vào tầm nhìn của dải ngày (không cuộn cả trang)
  useEffect(() => {
    const strip = stripRef.current;
    const el = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (strip && el) strip.scrollLeft = el.offsetLeft - strip.offsetLeft - 8;
  }, [date]);

  const dayList = Array.from({ length: days }, (_, i) => todayVN(i));
  const freeCount = avail?.slots.filter((s) => s.available).length ?? 0;

  return (
    <div className="stack">
      <div className="date-strip" ref={stripRef} role="group" aria-label={t('text091')}>
        {dayList.map((d, i) => {
          const [dow, dm] = shortDay(d).split(' ');
          const on = d === date;
          return (
            <button
              key={d}
              type="button"
              className="date-pill"
              aria-pressed={on}
              aria-label={`${i === 0 ? t('text092') : ''}${language === 'vi' ? shortDay(d) : new Intl.DateTimeFormat('en', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(`${d}T12:00:00+07:00`))}`}
              onClick={() => {
                onDateChange(d);
                onTimeChange(null);
              }}
            >
              <span className="date-pill__dow">{i === 0 ? t('text008') : language === 'vi' ? dow : new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(`${d}T12:00:00+07:00`))}</span>
              <span className="date-pill__num">{dm.slice(0, 2)}</span>
              <span className="date-pill__month">{language === 'vi' ? `Th${Number(dm.slice(3))}` : new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(`${d}T12:00:00+07:00`))}</span>
            </button>
          );
        })}
      </div>

      {!serviceIds.length ? (
        <p className="muted">{t('text093')}</p>
      ) : error ? (
        <div className="alert bad" role="alert">
          {error}
        </div>
      ) : (
        <>
          <div className="slot-grid" role="group" aria-label={language === 'vi' ? `Khung giờ ngày ${shortDay(date)}` : `Times for ${new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(`${date}T12:00:00+07:00`))}`} aria-busy={loading} id={`${idPrefix}-grid`}>
            {avail?.slots.map((s) => {
              const on = s.time === time;
              return (
                <button
                  key={s.time}
                  type="button"
                  className="slot"
                  aria-pressed={on}
                  disabled={!s.available}
                  title={s.available ? undefined : t(s.reason ?? 'Không khả dụng', 'Unavailable')}
                  aria-label={s.available ? `${s.time} — ${t('text094')}` : `${s.time} — ${t(s.reason ?? 'không khả dụng', 'unavailable')}`}
                  onClick={() => onTimeChange(on ? null : s.time)}
                >
                  {s.time}
                </button>
              );
            })}
          </div>
          {loading && !avail && <p className="muted small">{t('text095')}</p>}
          {avail && freeCount === 0 && (
            <div className="alert warn" role="status">
              {t('text096')}
            </div>
          )}
          <div className="legend small muted" aria-hidden="true">
            <span className="legend__item">
              <span className="legend__swatch legend__swatch--free" /> {t('text097')}
            </span>
            <span className="legend__item">
              <span className="legend__swatch legend__swatch--on" /> {t('text098')}
            </span>
            <span className="legend__item">
              <span className="legend__swatch legend__swatch--off" /> {t('text099')}
            </span>
          </div>
          <p className="small muted">{t('text100')}</p>
        </>
      )}
    </div>
  );
}
