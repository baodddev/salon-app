import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { APPOINTMENT_STATUS, date, shortDay, time, vnd } from '@salon/shared/format';
import type { Appointment } from '../lib/types';
import StatusBadge from './StatusBadge';
import { translateCatalog, useLanguage } from '../lib/language';

interface Props {
  appt: Appointment;
  hotline?: string;
  isMember: boolean;
  onAgain: () => void;
}

/** Màn hình xác nhận sau khi gửi yêu cầu đặt lịch thành công. */
export default function BookingConfirmation({ appt, hotline, isMember, onAgain }: Props) {
  const { language, t } = useLanguage();
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);
  const stylists = [...new Set(appt.items.map((i) => i.leadStylist?.fullName).filter(Boolean))];

  return (
    <section className="sheet confirm stack gap-20" aria-labelledby="confirm-title">
      <div className="spread">
        <div className="label">{t('text024')}</div>
        <StatusBadge status={appt.status} map={APPOINTMENT_STATUS} />
      </div>
      <h1 id="confirm-title" ref={headingRef} tabIndex={-1}>
        {t('text025')}
      </h1>
      <dl className="confirm__grid">
        <div>
          <dt className="label">{t('text026')}</dt>
          <dd className="confirm__code">{appt.code}</dd>
        </div>
        <div>
          <dt className="label">{t('text027')}</dt>
          <dd>
            {language === 'vi' ? `${shortDay(new Date(new Date(appt.startAt).getTime() + 7 * 3600000).toISOString().slice(0, 10))}/${date(appt.startAt).slice(6)}` : new Intl.DateTimeFormat('en', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(appt.startAt))} · {time(appt.startAt)} – {time(appt.endAt)}
          </dd>
        </div>
        <div>
          <dt className="label">{t('text028')}</dt>
          <dd>{appt.items.map((i) => translateCatalog(i.service.name, language)).join(', ')}</dd>
        </div>
        <div>
          <dt className="label">Stylist</dt>
          <dd>{stylists.join(', ') || t('text009')}</dd>
        </div>
      </dl>
      {appt.depositStatus === 'REQUIRED' && (
        <div className="alert warn" role="note">
          <strong className="text">{t('dynamic004', { p0: vnd(appt.depositAmount) })}</strong> {t('text029')}
        </div>
      )}
      <p className="muted">
        {t('text030')} <strong className="text">{hotline ?? ''}</strong>.
      </p>
      <div className="row">
        {isMember ? (
          <Link to="/tai-khoan" className="btn btn-dark">
            {t('text031')}
          </Link>
        ) : (
          <Link to="/dang-ky" className="btn btn-dark">
            {t('text032')}
          </Link>
        )}
        <button type="button" className="btn btn-outline" onClick={onAgain}>
          {t('text033')}
        </button>
        <Link to="/" className="btn btn-ghost">
          {t('text034')}
        </Link>
      </div>
    </section>
  );
}
