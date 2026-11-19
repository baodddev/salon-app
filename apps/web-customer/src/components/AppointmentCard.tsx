import { translateCatalog, useLanguage } from '../lib/language';
import { customerError } from '../lib/errors';
import { useState } from 'react';
import { api, ApiError } from '@salon/shared/api';
import { APPOINTMENT_STATUS, shortDay, time as fmtTime, vnd } from '@salon/shared/format';
import type { Appointment } from '../lib/types';
import StatusBadge from './StatusBadge';
import SlotPicker from './SlotPicker';

interface Props {
  appt: Appointment;
  lockHours: number;
  hotline: string;
  onChanged: () => void;
}

/** "YYYY-MM-DD" theo giờ VN của một timestamp ISO. */
function ymdVN(iso: string) {
  return new Date(new Date(iso).getTime() + 7 * 3600000).toISOString().slice(0, 10);
}

export default function AppointmentCard({ appt, lockHours, hotline, onChanged }: Props) {
  const { language, t } = useLanguage();
  const [mode, setMode] = useState<'view' | 'reschedule' | 'cancel'>('view');
  const [date, setDate] = useState(ymdVN(appt.startAt));
  const [time, setTime] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hoursLeft = (new Date(appt.startAt).getTime() - Date.now()) / 3600000;
  const locked = hoursLeft < lockHours;
  const services = appt.items.map((i) => translateCatalog(i.service.name, language)).join(' + ');
  const stylists = [...new Set(appt.items.map((i) => i.leadStylist?.fullName).filter(Boolean))].join(', ');
  const isToday = ymdVN(appt.startAt) === ymdVN(new Date().toISOString());
  // Giữ stylist khách đã chọn khi đổi giờ; lịch "tự phân công" thì để salon xếp lại
  const keepStylistId = appt.autoAssigned === false ? appt.items[0]?.leadStylist?.id ?? null : null;
  const titleId = `appt-${appt.id}-title`;

  async function run(path: string, body: unknown) {
    setBusy(true);
    setError(null);
    try {
      await api(`/appointments/${appt.id}/${path}`, { body });
      setMode('view');
      onChanged();
    } catch (e) {
      setError(customerError(e, language));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="card stack appt-card" aria-labelledby={titleId}>
      <div className="spread">
        {locked ? <span className="badge warn">{t('dynamic001', { p0: lockHours })}</span> : <span className="small muted">{t('text007')} {appt.code}</span>}
        <StatusBadge status={appt.status} map={APPOINTMENT_STATUS} />
      </div>
      <div className="stack gap-4">
        <h3 id={titleId}>
          {isToday ? t('text008') : language === 'vi' ? shortDay(ymdVN(appt.startAt)) : new Intl.DateTimeFormat('en', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(appt.startAt))} · {fmtTime(appt.startAt)} – {fmtTime(appt.endAt)}
        </h3>
        <p className="muted">
          {services} · {stylists ? `Stylist ${stylists}` : t('text009')}
        </p>
        {appt.branch && <p className="small muted">{language === 'vi' ? 'Chi nhánh' : 'Branch'}: {appt.branch.name}</p>}
        {appt.stylistChangeNote && (
          <p className="small warn-ink">{t('text010')}</p>
        )}
        {appt.depositStatus === 'REQUIRED' && <p className="small warn-ink">{t('text011')} {vnd(appt.depositAmount)}</p>}
        {appt.depositStatus === 'PAID' && <p className="small ok-ink">{t('text012')} {vnd(appt.depositAmount)}</p>}
      </div>

      {mode === 'view' && (
        <div className="row gap-8">
          <button type="button" className="btn btn-outline" disabled={locked} onClick={() => setMode('reschedule')}>
            {t('text013')}
          </button>
          <button type="button" className="btn btn-danger" disabled={locked} onClick={() => setMode('cancel')}>
            {t('text014')}
          </button>
        </div>
      )}

      {mode === 'cancel' && (
        <div className="confirm-box stack gap-12" role="group" aria-label={t('text015')}>
          <p>{t('dynamic002', { p0: appt.code })}</p>
          <div className="row gap-8">
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => run('cancel', {})}>
              {busy ? t('text016') : t('text017')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setMode('view')}>
              {t('text018')}
            </button>
          </div>
        </div>
      )}

      {mode === 'reschedule' && (
        <div className="confirm-box stack gap-12" role="group" aria-label={t('text019')}>
          <div className="display-14">{t('text020')}</div>
          <SlotPicker
            serviceIds={appt.items.map((i) => i.service.id)}
            stylistId={keepStylistId}
            branchId={appt.branch?.id}
            excludeAppointmentId={appt.id}
            date={date}
            time={time}
            onDateChange={setDate}
            onTimeChange={setTime}
            idPrefix={`rs-${appt.id}`}
          />
          <div className="row gap-8">
            <button
              type="button"
              className="btn btn-gold"
              disabled={!time || busy}
              onClick={() => time && run('reschedule', { date, time, stylistId: keepStylistId ?? undefined })}
            >
              {busy ? t('text021') : time ? t('rescheduleTo', { p0: language === 'vi' ? shortDay(date) : date, p1: time }) : t('text019')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setMode('view')}>
              {t('text022')}
            </button>
          </div>
          <p className="small muted">{t('text023')}</p>
        </div>
      )}

      {error && (
        <div className="alert bad" role="alert">
          {error}
        </div>
      )}
      {locked && (
        <p role="note" className="small-14 muted">
          {t('dynamic003', { p0: lockHours })} <strong className="text">{hotline}</strong>.
        </p>
      )}
    </article>
  );
}
