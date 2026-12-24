import { FormEvent, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@salon/shared/auth';
import { useLanguage } from '../lib/language';
import { customerError } from '../lib/errors';
import { setFlash } from '../lib/flash';
import { validatePassword } from '../lib/password';
import { resolveSalonHotline, useSalonData } from '../lib/salon-data';
import AuthShell from '../components/AuthShell';
import PasswordField from '../components/PasswordField';

type Field = 'current' | 'next' | 'confirm';

export default function ChangePassword() {
  const { language, t, translateStored } = useLanguage();
  const { user, loading, changePassword, logout } = useAuth();
  const { info, branches } = useSalonData();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading) return <div className="container page-shell muted">{t('text054')}</div>;
  if (user?.role !== 'CUSTOMER') return <Navigate to="/dang-nhap?next=/doi-mat-khau" replace />;
  const forced = !!user.mustChangePassword || params.get('bat-buoc') === '1';
  const hotline = resolveSalonHotline(info, branches);

  const set = (k: Field) => (v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const errs: Partial<Record<Field, string>> = {};
    if (!form.current) errs.current = forced ? t('text172') : t('text173');
    const pw = validatePassword(form.next);
    if (pw) {
      errs.next = t(
        pw,
        form.next
          ? 'Password must contain at least 6 characters, including letters and numbers.'
          : 'Please enter a password.',
      );
    } else if (form.next === form.current) {
      errs.next = t('text174');
    }
    if (!form.confirm) errs.confirm = t('text175');
    else if (form.confirm !== form.next) errs.confirm = t('text176');
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await changePassword(form.current, form.next);
      setFlash('password-changed');
      navigate('/tai-khoan', { replace: true });
    } catch (err) {
      setFormError(customerError(err, language));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title={t('text005')}
      lead={forced ? t('text178') : t('text179')}
      perks={forced ? [t('text180'), t('text181')] : [t('text182'), t('text183')]}
    >
      <form className="stack-md" onSubmit={submit} noValidate>
        {forced && (
          <div className="alert alert--warn" role="note">
            <span>
              <strong>
                {t('text002')} {user.username ?? user.name}:
              </strong>{' '}
              {t('text184')}
            </span>
          </div>
        )}

        <PasswordField
          label={forced ? t('text185') : t('text186')}
          value={form.current}
          onChange={set('current')}
          autoComplete="current-password"
          error={errors.current}
        />

        <PasswordField
          label={t('text187')}
          value={form.next}
          onChange={set('next')}
          autoComplete="new-password"
          error={errors.next}
          showRules
        />

        <PasswordField
          label={t('text188')}
          value={form.confirm}
          onChange={set('confirm')}
          autoComplete="new-password"
          error={errors.confirm}
        />

        {formError && (
          <div className="alert alert--bad" role="alert">
            {translateStored(formError)}
          </div>
        )}

        <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
          {busy ? t('text071') : t('text189')}
        </button>

        {forced ? (
          <p className="text-xs muted">
            {t('text190')} <strong className="tabular">{hotline ?? ''}</strong> {t('text191')}{' '}
            <button
              type="button"
              className="btn-link text-xs"
              onClick={() => {
                navigate('/dang-nhap');
                window.setTimeout(logout, 0);
              }}
            >
              {t('text192')}
            </button>
            .
          </p>
        ) : (
          <p className="muted text-sm">
            <Link to="/tai-khoan">{t('text193')}</Link>
          </p>
        )}
      </form>
    </AuthShell>
  );
}
