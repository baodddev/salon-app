import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '@salon/shared/auth';
import AccountMenu from './AccountMenu';
import { useLanguage } from '../lib/language';

interface Props {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const NAV = [
  { to: '/#dich-vu', label: 'Dịch vụ & bảng giá', en: 'Services & prices' },
  { to: '/#stylist', label: 'Stylist', en: 'Stylists' },
  { to: '/#thanh-vien', label: 'Thành viên', en: 'Membership' },
  { to: '/#lien-he', label: 'Liên hệ', en: 'Contact' },
];

export default function SiteHeader({ theme, onToggleTheme }: Props) {
  const { user } = useAuth();
  const { language, setLanguage, t } = useLanguage();
  const isCustomer = user?.role === 'CUSTOMER';
  return (
    <header className="site-header">
      <div className="container site-header__inner">
        <Link to="/" className="brand">
          Atelier Luxury Haircare
        </Link>
        <nav aria-label={t('text085')} className="site-nav">
          {NAV.map((n) => (
            <Link key={n.to} to={n.to}>
              {t(n.label, n.en)}
            </Link>
          ))}
        </nav>
        <div className="site-header__actions">
          <label className="language-select">
            <span className="sr-only">{t('text086')}</span>
            <svg className="language-select__globe" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9S9.5 5.5 12 3Z" />
            </svg>
            <select value={language} onChange={(e) => setLanguage(e.target.value as 'vi' | 'en')}>
              <option value="vi">Tiếng Việt</option>
              <option value="en">English</option>
            </select>
            <svg className="language-select__chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
          </label>
          <button type="button" className="btn btn-outline btn-sm" onClick={onToggleTheme}>
            {theme === 'dark' ? t('text087') : t('text088')}
          </button>
          {isCustomer ? (
            <AccountMenu />
          ) : (
            <NavLink to="/dang-nhap" className="btn btn-outline">
              {t('text089')}
            </NavLink>
          )}
          <Link to="/dat-lich" className="btn btn-gold">
            {t('text090')}
          </Link>
        </div>
      </div>
    </header>
  );
}
