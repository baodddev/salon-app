import { FormEvent, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@salon/shared/auth';
import { useLanguage } from '../lib/language';
import { customerError } from '../lib/errors';
import AuthShell from '../components/AuthShell';
import PasswordField from '../components/PasswordField';
import GoogleSignIn from '../components/GoogleSignIn';

/** Chỉ cho phép chuyển hướng nội bộ. */
export function safeNext(v: string | null) {
  return v && v.startsWith('/') && !v.startsWith('//') ? v : '/tai-khoan';
}

export const FORCE_CHANGE_PATH = '/doi-mat-khau?bat-buoc=1';

export default function Login() {
  const { language, t, translateStored } = useLanguage();
  const { user, login, logout } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const nextParam = params.get('next');
  const next = safeNext(nextParam);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ phone?: string; password?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);

  if (user?.role === 'CUSTOMER') {
    return <Navigate to={user.mustChangePassword ? FORCE_CHANGE_PATH : next} replace />;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!phone.trim()) errs.phone = t('text246');
    if (!password) errs.password = t('text247');
    setErrors(errs);
    if (errs.phone || errs.password) return;
    setBusy(true);
    try {
      const u = await login(phone.replace(/\s/g, ''), password);
      if (u.role !== 'CUSTOMER') {
        logout();
        setErrors({ form: t('text248') });
        return;
      }
      navigate(u.mustChangePassword ? FORCE_CHANGE_PATH : next, { replace: true });
    } catch (err) {
      setErrors({ form: customerError(err, language) });
    } finally {
      setBusy(false);
    }
  }

  const qs = nextParam ? `?next=${encodeURIComponent(next)}` : '';

  return (
    <AuthShell title={t('text089')} lead={t('text249')}>
      <form className="stack-md" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="login-phone" className="field__label">
            {t('text074')}
          </label>
          <input
            id="login-phone"
            className="input"
            type="tel"
            inputMode="tel"
            autoComplete="username"
            placeholder="09xx xxx xxx"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            aria-invalid={errors.phone ? true : undefined}
            aria-describedby={errors.phone ? 'login-phone-err' : undefined}
          />
          {errors.phone && (
            <span id="login-phone-err" className="field__error">
              {translateStored(errors.phone)}
            </span>
          )}
        </div>

        <PasswordField
          label={t('text250')}
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          error={errors.password}
        />

        <div className="spread text-sm">
          <span />
          <Link to="/quen-mat-khau">{t('text251')}</Link>
        </div>

        {errors.form && (
          <div className="alert alert--bad" role="alert">
            {translateStored(errors.form)}
          </div>
        )}

        <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
          {busy ? t('text252') : t('text089')}
        </button>

        <p className="muted text-sm">
          {t('text253')} <Link to={`/dang-ky${qs}`}>{t('text235')}</Link>
        </p>
        <p className="text-xs muted">
          {t('text254')} <Link to="/dat-lich">{t('text255')}</Link>.
        </p>
      </form>
      <div style={{ marginTop: 'var(--space-6)' }}>
        <GoogleSignIn
          onDone={(u) => navigate(u.mustChangePassword ? FORCE_CHANGE_PATH : next, { replace: true })}
        />
      </div>
    </AuthShell>
  );
}
