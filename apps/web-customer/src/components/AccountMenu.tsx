import { KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@salon/shared/auth';
import { useLanguage } from '../lib/language';

/** Menu tài khoản trên thanh điều hướng: mở/đóng bằng chuột hoặc bàn phím, Esc trả focus về nút mở. */
export default function AccountMenu() {
  const { user, logout } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const firstName = (user?.name ?? '').trim().split(/\s+/).slice(-1)[0] || 'Tài khoản';

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    wrapRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!open) return;
    const items = [...(wrapRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const idx = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      btnRef.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(idx + 1) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(idx - 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <div className="acct-menu" ref={wrapRef} onKeyDown={onKeyDown}>
      <button
        ref={btnRef}
        type="button"
        className="btn btn-secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="acct-menu__avatar" aria-hidden="true">
          {firstName[0]?.toUpperCase()}
        </span>
        <span>{t('text002')}</span>
        <span className="sr-only">
          {t('text003')} {user?.name}
        </span>
      </button>
      {open && (
        <div id={menuId} role="menu" aria-label={t('text002')} className="acct-menu__list">
          <div className="acct-menu__who" role="presentation">
            <span className="acct-menu__name">{user?.name}</span>
            {user?.username && <span className="acct-menu__phone">{user.username}</span>}
          </div>
          <Link role="menuitem" to="/tai-khoan" className="acct-menu__item">
            {t('text004')}
          </Link>
          <Link role="menuitem" to="/doi-mat-khau" className="acct-menu__item">
            {t('text005')}
          </Link>
          <button
            role="menuitem"
            type="button"
            className="acct-menu__item acct-menu__item--danger"
            onClick={() => {
              navigate('/');
              window.setTimeout(logout, 0);
            }}
          >
            {t('text006')}
          </button>
        </div>
      )}
    </div>
  );
}
