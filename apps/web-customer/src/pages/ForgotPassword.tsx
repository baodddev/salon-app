import { useLanguage } from '../lib/language';
import { customerError } from '../lib/errors';
import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '@salon/shared/api';
import { useSalonData } from '../lib/salon-data';
import AuthShell from '../components/AuthShell';

const PHONE_RE = /^0\d{9,10}$/;

export default function ForgotPassword() {
  const { language, t, translateStored } = useLanguage();
  const { info } = useSalonData();
  const [phone, setPhone] = useState('');
  const [fullName, setFullName] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<{ phone?: string; fullName?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
        body: { phone: phone.replace(/\s/g, ''), fullName: fullName.trim(), note: note.trim() || undefined },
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
      eyebrow={t('text196')}
      title={t('text197')}
      lead={t('text198')}
      perks={language === 'vi' ? ['Gửi yêu cầu với số điện thoại đã đăng ký.', 'Lễ tân gọi lại để xác minh danh tính.', 'Đăng nhập bằng mật khẩu tạm, rồi đặt mật khẩu mới.'] : ['Submit your registered phone number.', 'Reception will call to verify your identity.', 'Sign in with the temporary password and set a new one.']}
    >
      {done ? (
        <div className="stack" role="status">
          <div className="label">{t('text199')}</div>
          <h2 className="step-title">{t('text200')}</h2>
          <div className="alert ok">{t('text201')}</div>
          <p className="muted">
            {t('text202')} <strong className="text">{info?.hotline ?? ''}</strong>
            {info ? ` (${info.openTime}–${info.closeTime} ${t('text203')})` : ''}.
          </p>
          <Link to="/dang-nhap" className="btn btn-dark">
            {t('text204')}
          </Link>
        </div>
      ) : (
        <form className="stack" onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor="fp-phone" className="lbl">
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
              <span id="fp-phone-err" className="field-error">
                {translateStored(errors.phone)}
              </span>
            )}
          </div>
          <div className="field">
            <label htmlFor="fp-name" className="lbl">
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
              <span id="fp-name-err" className="field-error">
                {translateStored(errors.fullName)}
              </span>
            )}
          </div>
          <div className="field">
            <label htmlFor="fp-note" className="lbl">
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
            <div className="alert bad" role="alert">
              {translateStored(formError)}
            </div>
          )}
          <button type="submit" className="btn btn-gold btn-lg" disabled={busy}>
            {busy ? t('text049') : t('text208')}
          </button>
          <p className="muted">
            {t('text209')} <Link to="/dang-nhap">{t('text089')}</Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}
