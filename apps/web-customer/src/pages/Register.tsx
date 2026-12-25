import { SyntheticEvent, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '@salon/shared/auth';
import { ApiError } from '@salon/shared/api';
import { todayVN } from '@salon/shared/format';
import { PHONE_RE } from '@salon/shared/validation';
import { useLanguage } from '../lib/language';
import { customerError } from '../lib/errors';
import { setFlash } from '../lib/flash';
import { PASSWORD_HINT, validatePassword } from '../lib/password';
import AuthShell from '../components/AuthShell';
import PasswordField from '../components/PasswordField';
import GoogleSignIn from '../components/GoogleSignIn';

type Field = 'fullName' | 'phone' | 'password' | 'confirm' | 'consent' | 'otp';

export default function Register() {
  const { language, t, translateStored } = useLanguage();
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ fullName: '', phone: '', password: '', confirm: '', birthDate: '' });
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<{ text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');

  if (user?.role === 'CUSTOMER') return <Navigate to="/tai-khoan" replace />;

  const set = (k: keyof typeof form) => (v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    if (errors[k as Field]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  function validate() {
    const e: Partial<Record<Field, string>> = {};
    if (!form.fullName.trim()) e.fullName = t('text132');
    if (!PHONE_RE.test(form.phone.replace(/\s/g, ''))) e.phone = t('text194');
    const pw = validatePassword(form.password);
    if (pw) {
      e.password = t(
        pw,
        form.password
          ? 'Password must contain at least 6 characters, including letters and numbers.'
          : 'Please enter a password.',
      );
    }
    if (!form.confirm) e.confirm = t('text260');
    else if (form.confirm !== form.password) e.confirm = t('text176');
    if (!consent) e.consent = t('text261');
    if (otpSent && !/^\d{6}$/.test(otp.trim())) {
      e.otp = t('Nhập mã OTP gồm 6 chữ số.', 'Enter the 6-digit code.');
    }
    return e;
  }

  async function submit(ev: SyntheticEvent, resend = false) {
    ev.preventDefault();
    setFormError(null);
    const e = validate();
    if (resend) delete e.otp;
    setErrors(e);
    if (Object.keys(e).length) {
      document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    setBusy(true);
    try {
      await register({
        fullName: form.fullName.trim(),
        phone: form.phone.replace(/\s/g, ''),
        password: form.password,
        birthDate: form.birthDate || undefined,
        otp: otpSent && !resend ? otp.trim() : undefined,
      });
      setFlash('welcome');
      navigate('/tai-khoan', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.rule === 'OTP_REQUIRED') {
        setOtpSent(true);
        setOtp('');
        return;
      }
      setFormError({ text: customerError(err, language) });
    } finally {
      setBusy(false);
    }
  }

  const err = (k: Field) =>
    errors[k] ? (
      <span id={`reg-${k}-err`} className="field__error">
        {translateStored(errors[k]!)}
      </span>
    ) : null;

  const aria = (k: Field) => ({
    'aria-invalid': errors[k] ? true : undefined,
    'aria-describedby': errors[k] ? `reg-${k}-err` : undefined,
  });

  return (
    <AuthShell title={t('text235')} lead={t('text262')}>
      <form className="stack-md" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="reg-fullName" className="field__label">
            {t('text069')}
          </label>
          <input
            id="reg-fullName"
            className="input"
            autoComplete="name"
            value={form.fullName}
            onChange={(e) => set('fullName')(e.target.value)}
            {...aria('fullName')}
          />
          {err('fullName')}
        </div>

        <div className="field">
          <label htmlFor="reg-phone" className="field__label">
            {t('text263')}
          </label>
          <input
            id="reg-phone"
            className="input"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="09xx xxx xxx"
            value={form.phone}
            onChange={(e) => set('phone')(e.target.value)}
            {...aria('phone')}
          />
          {err('phone')}
        </div>

        {otpSent && (
          <div className="field">
            <label htmlFor="reg-otp" className="field__label">
              {t('Mã OTP', 'Verification code')}
            </label>
            <p className="field__hint" role="status">
              {t(
                'Nhập mã 6 số vừa gửi tới số điện thoại này để xác minh bạn là chủ số.',
                'Enter the 6-digit code we just sent to this phone number to confirm it is yours.',
              )}
            </p>
            <input
              id="reg-otp"
              className="input"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={otp}
              onChange={(e) => {
                setOtp(e.target.value);
                setErrors((x) => ({ ...x, otp: undefined }));
              }}
              {...aria('otp')}
            />
            {err('otp')}
            <div>
              <button
                type="button"
                className="btn-link text-xs"
                disabled={busy}
                onClick={(e) => void submit(e, true)}
              >
                {t('Gửi lại mã', 'Resend code')}
              </button>
            </div>
          </div>
        )}

        <PasswordField
          label={t('text250')}
          value={form.password}
          onChange={set('password')}
          autoComplete="new-password"
          error={errors.password}
          showRules
        />

        <PasswordField
          label={t('text264')}
          value={form.confirm}
          onChange={set('confirm')}
          autoComplete="new-password"
          error={errors.confirm}
        />

        <div className="field">
          <label htmlFor="reg-birth" className="field__label">
            {t('text265')}
          </label>
          <input
            id="reg-birth"
            className="input"
            type="date"
            max={todayVN()}
            value={form.birthDate}
            onChange={(e) => set('birthDate')(e.target.value)}
          />
        </div>

        <div className="stack-xs">
          <label className="check-row">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => {
                setConsent(e.target.checked);
                setErrors((x) => ({ ...x, consent: undefined }));
              }}
              {...aria('consent')}
            />
            <span className="muted">
              {t('text266')}{' '}
              <Link to="/chinh-sach" target="_blank" rel="noopener">
                {t('text267')}
              </Link>
              .
            </span>
          </label>
          {err('consent')}
        </div>

        {formError && (
          <div className="alert alert--bad" role="alert">
            {translateStored(formError.text)}
          </div>
        )}

        <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
          {busy ? t('text268') : t('text269')}
        </button>

        <p className="muted text-sm">
          {t('text270')} <Link to="/dang-nhap">{t('text089')}</Link>
        </p>
        <p className="sr-only">
          {t(PASSWORD_HINT, 'At least 6 characters, including letters and numbers.')}
        </p>
      </form>
      <div style={{ marginTop: 'var(--space-6)' }}>
        <GoogleSignIn
          onDone={() => {
            setFlash('welcome');
            navigate('/tai-khoan', { replace: true });
          }}
        />
      </div>
    </AuthShell>
  );
}
