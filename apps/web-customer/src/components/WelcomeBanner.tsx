import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import type { Flash } from '../lib/flash';
import { useLanguage } from '../lib/language';

interface Props {
  kind: Flash;
  lockHours: number;
  onClose: () => void;
}

/** Banner một lần: chào mừng thành viên mới / xác nhận đã đổi mật khẩu. */
export default function WelcomeBanner({ kind, lockHours, onClose }: Props) {
  const { t } = useLanguage();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => ref.current?.focus(), []);

  if (kind === 'password-changed') {
    return (
      <section ref={ref} tabIndex={-1} className="welcome card spread" role="status" aria-label={t('text101')}>
        <div className="stack gap-4">
          <div className="label">{t('text102')}</div>
          <strong className="display-14">{t('text103')}</strong>
          <span className="muted small-14">{t('text104')}</span>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
          {t('text105')}
        </button>
      </section>
    );
  }

  return (
    <section ref={ref} tabIndex={-1} className="welcome card stack gap-16" aria-labelledby="welcome-title">
      <div className="spread">
        <div className="stack gap-4">
          <div className="label">{t('text106')}</div>
          <h2 id="welcome-title" className="step-title">
            {t('text107')}
          </h2>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label={t('text108')}>
          {t('text105')}
        </button>
      </div>
      <ul className="welcome__perks">
        <li>
          <strong className="display-14">{t('text109')}</strong>
          <span className="muted small-14">{t('text110')}</span>
        </li>
        <li>
          <strong className="display-14">{t('text111')}</strong>
          <span className="muted small-14">{t('dynamic006', { p0: lockHours })}</span>
        </li>
        <li>
          <strong className="display-14">{t('text112')}</strong>
          <span className="muted small-14">{t('text113')}</span>
        </li>
      </ul>
      <div className="row">
        <Link to="/dat-lich" className="btn btn-gold">
          {t('text114')}
        </Link>
      </div>
    </section>
  );
}
