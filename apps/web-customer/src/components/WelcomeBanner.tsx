import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import type { Flash } from '../lib/flash';
import { useLanguage } from '../lib/language';

interface Props {
  kind: Flash;
  lockHours: number;
  onClose: () => void;
}

/** Thông báo một lần sau khi đăng ký thành viên hoặc đổi mật khẩu thành công. */
export default function WelcomeBanner({ kind, lockHours, onClose }: Props) {
  const { t } = useLanguage();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);

  if (kind === 'password-changed') {
    return (
      <section
        ref={ref}
        tabIndex={-1}
        className="welcome-banner spread"
        role="status"
        aria-label={t('text101')}
      >
        <div className="stack-xs">
          <strong>{t('text103')}</strong>
          <span className="muted text-sm">{t('text104')}</span>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
          {t('text105')}
        </button>
      </section>
    );
  }

  return (
    <section
      ref={ref}
      tabIndex={-1}
      className="welcome-banner stack-md"
      aria-labelledby="welcome-title"
    >
      <div className="spread">
        <h2 id="welcome-title">{t('text107')}</h2>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={onClose}
          aria-label={t('text108')}
        >
          {t('text105')}
        </button>
      </div>
      <ul className="welcome-perks">
        <li>
          <strong className="text-sm">{t('text109')}</strong>
          <span className="muted text-xs">{t('text110')}</span>
        </li>
        <li>
          <strong className="text-sm">{t('text111')}</strong>
          <span className="muted text-xs">{t('dynamic006', { p0: lockHours })}</span>
        </li>
        <li>
          <strong className="text-sm">{t('text112')}</strong>
          <span className="muted text-xs">{t('text113')}</span>
        </li>
      </ul>
      <div>
        <Link to="/dat-lich" className="btn btn-primary">
          {t('text114')}
        </Link>
      </div>
    </section>
  );
}
