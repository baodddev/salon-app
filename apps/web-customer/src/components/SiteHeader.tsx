import { useEffect, useId, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '@salon/shared/auth';
import AccountMenu from './AccountMenu';
import { useLanguage } from '../lib/language';
import { useSalonData } from '../lib/salon-data';

interface Props {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const NAV = [
  { to: '/#dich-vu', vi: 'Dịch vụ & bảng giá', en: 'Services & prices' },
  { to: '/#stylist', vi: 'Đội ngũ thợ', en: 'Stylists' },
  { to: '/#chi-nhanh', vi: 'Chi nhánh', en: 'Branches' },
  { to: '/chinh-sach', vi: 'Chính sách', en: 'Policy' },
];

export default function SiteHeader({ theme, onToggleTheme }: Props) {
  const { user } = useAuth();
  const { info } = useSalonData();
  const { language, setLanguage, t } = useLanguage();
  const { pathname, hash } = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const isCustomer = user?.role === 'CUSTOMER';

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname, hash]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  const brandName = info?.name ?? 'Atelier Luxury Haircare';
  const nextLanguage = language === 'vi' ? 'en' : 'vi';

  return (
    <header className="site-header">
      <div className="container site-header__inner">
        <div className="site-header__left">
          <Link to="/" className="brand">
            {brandName}
          </Link>
          <nav aria-label={t('text085')} className="site-nav">
            {NAV.map((item) => {
              const isCurrent = item.to.startsWith('/#')
                ? pathname === '/' && hash === item.to.slice(1)
                : pathname === item.to;
              return (
                <Link key={item.to} to={item.to} aria-current={isCurrent ? 'page' : undefined}>
                  {language === 'vi' ? item.vi : item.en}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="site-header__right">
          <button
            type="button"
            className="util-btn site-header__desktop-only"
            aria-label={language === 'vi' ? 'Chuyển sang tiếng Anh' : 'Switch to Vietnamese'}
            onClick={() => setLanguage(nextLanguage)}
          >
            {language === 'vi' ? 'EN' : 'VI'}
          </button>
          <button
            type="button"
            className="util-btn site-header__desktop-only"
            aria-label={theme === 'dark' ? t('text087') : t('text088')}
            onClick={onToggleTheme}
          >
            {theme === 'dark' ? t('text087') : t('text088')}
          </button>
          <div className="site-header__desktop-only">
            {isCustomer ? (
              <AccountMenu />
            ) : (
              <NavLink to="/dang-nhap" className="btn btn-secondary">
                {t('text089')}
              </NavLink>
            )}
          </div>
          <Link
            to="/dat-lich"
            className="btn btn-primary"
            aria-current={pathname === '/dat-lich' ? 'page' : undefined}
          >
            {t('text090')}
          </Link>
          <button
            ref={triggerRef}
            type="button"
            className="util-btn menu-trigger"
            aria-expanded={drawerOpen}
            aria-controls={drawerId}
            aria-label={drawerOpen ? (language === 'vi' ? 'Đóng menu' : 'Close menu') : (language === 'vi' ? 'Mở menu' : 'Open menu')}
            onClick={() => setDrawerOpen((v) => !v)}
          >
            {drawerOpen ? (language === 'vi' ? 'Đóng' : 'Close') : 'Menu'}
          </button>
        </div>
      </div>

      <div id={drawerId} className="mobile-drawer" data-open={drawerOpen ? 'true' : 'false'}>
        <div className="container">
          <nav aria-label={language === 'vi' ? 'Điều hướng di động' : 'Mobile navigation'} className="mobile-drawer__links">
            {NAV.map((item) => (
              <Link key={item.to} to={item.to} onClick={() => setDrawerOpen(false)}>
                {language === 'vi' ? item.vi : item.en}
              </Link>
            ))}
            {isCustomer ? (
              <Link to="/tai-khoan" onClick={() => setDrawerOpen(false)}>
                {t('text004')}
              </Link>
            ) : (
              <Link to="/dang-nhap" onClick={() => setDrawerOpen(false)}>
                {t('text089')}
              </Link>
            )}
          </nav>
          <div className="mobile-drawer__utils">
            <button
              type="button"
              className="util-btn"
              onClick={() => setLanguage(nextLanguage)}
            >
              {language === 'vi' ? 'English' : 'Tiếng Việt'}
            </button>
            <button type="button" className="util-btn" onClick={onToggleTheme}>
              {theme === 'dark' ? t('text087') : t('text088')}
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
