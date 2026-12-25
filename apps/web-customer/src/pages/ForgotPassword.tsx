import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { PHONE_RE } from '@salon/shared/validation';
import { useLanguage } from '../lib/language';
import { customerError } from '../lib/errors';
import { resolveSalonHotline, useSalonData } from '../lib/salon-data';
import AuthShell from '../components/AuthShell';

export default function ForgotPassword() {
  const { language, t, translateStored } = useLanguage();
  const { info, branches } = useSalonData();
  const [phone, setPhone] = useState('');
  const [fullName, setFullName] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<{ phone?: string; fullName?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const hotline = resolveSalonHotline(info, branches);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const errs: typeof errors = {};
    if (!PHONE_RE.test(phone.replace(/\s/g, ''))) errs.phone = t('text194');
    if (!fullName.trim()) errs.fullName = t('text195');
    setErrors(errs);
    if (errs.phone || errs.fullName) return;
    setBusy(true);
    try {
      await api<{ ok: boolean; message: string }>('/auth/forgot-password', {
        body: {
          phone: phone.replace(/\s/g, ''),
          fullName: fullName.trim(),
          note: note.trim() || undefined,
        },
      });
      setDone('sent');
    } catch (err) {
      setFormError(customerError(err, language));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title={t('text197')}
      lead={t('text198')}
      perks={
        language === 'vi'
          ? [
              'Gửi yêu cầu bằng số điện thoại đã đăng ký.',
              'Lễ tân gọi lại xác minh thông tin và cấp mật khẩu tạm.',
              'Đăng nhập bằng mật khẩu tạm, rồi đổi sang mật khẩu mới.',
            ]
          : [
              'Submit your registered phone number.',
              'Reception calls back to verify your identity.',
              'Sign in with the temporary password and choose a new one.',
            ]
      }
    >
      {done ? (
        <div className="stack-md" role="status">
          <h2>{t('text200')}</h2>
          <div className="alert alert--ok">{t('text201')}</div>
          {hotline && (
            <p className="muted text-sm">
              {t('text202')} <strong className="tabular">{hotline}</strong>
              {info ? ` (${info.openTime} - ${info.closeTime} ${t('text203')})` : ''}.
            </p>
          )}
          <div>
            <Link to="/dang-nhap" className="btn btn-primary">
              {t('text204')}
            </Link>
          </div>
        </div>
      ) : (
        <form className="stack-md" onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor="fp-phone" className="field__label">
              {t('text205')}
            </label>
            <input
              id="fp-phone"
              className="input"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="09xx xxx xxx"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              aria-invalid={errors.phone ? true : undefined}
              aria-describedby={errors.phone ? 'fp-phone-err' : undefined}
            />
            {errors.phone && (
              <span id="fp-phone-err" className="field__error">
                {translateStored(errors.phone)}
              </span>
            )}
          </div>

          <div className="field">
            <label htmlFor="fp-name" className="field__label">
              {t('text069')}
            </label>
            <input
              id="fp-name"
              className="input"
              autoComplete="name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              aria-invalid={errors.fullName ? true : undefined}
              aria-describedby={errors.fullName ? 'fp-name-err' : undefined}
            />
            {errors.fullName && (
              <span id="fp-name-err" className="field__error">
                {translateStored(errors.fullName)}
              </span>
            )}
          </div>

          <div className="field">
            <label htmlFor="fp-note" className="field__label">
              {t('text206')}
            </label>
            <textarea
              id="fp-note"
              className="input"
              rows={3}
              maxLength={500}
              placeholder={t('text207')}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {formError && (
            <div className="alert alert--bad" role="alert">
              {translateStored(formError)}
            </div>
          )}

          <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
            {busy ? t('text049') : t('text208')}
          </button>

          <p className="muted text-sm">
            {t('text209')} <Link to="/dang-nhap">{t('text089')}</Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}
