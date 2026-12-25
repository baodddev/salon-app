import { FormEvent, useEffect, useRef, useState } from 'react';
import { ApiError } from '@salon/shared/api';
import { useAuth, type User } from '@salon/shared/auth';
import { PHONE_RE } from '@salon/shared/validation';
import { useLanguage } from '../lib/language';
import { customerError } from '../lib/errors';

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

type Gis = {
  accounts: {
    id: {
      initialize(o: { client_id: string; callback: (r: { credential: string }) => void }): void;
      renderButton(el: HTMLElement, o: Record<string, unknown>): void;
    };
  };
};

declare global {
  interface Window {
    google?: Gis;
  }
}

let gisScript: Promise<void> | undefined;
const loadGis = () =>
  (gisScript ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gisScript = undefined;
      reject(new Error('gsi'));
    };
    document.head.appendChild(s);
  }));

type Payload = { credential: string; phone?: string; otp?: string };

export const googleEnabled = !!CLIENT_ID;

export function GoogleButton({ onCredential, text = 'continue_with' }: { onCredential: (credential: string) => void; text?: string }) {
  const { language, t } = useLanguage();
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const cb = useRef(onCredential);
  cb.current = onCredential;

  useEffect(() => {
    if (!CLIENT_ID) return;
    let live = true;
    loadGis().then(
      () => {
        if (!live || !box.current || !window.google) return;
        window.google.accounts.id.initialize({ client_id: CLIENT_ID, callback: (r) => cb.current(r.credential) });
        window.google.accounts.id.renderButton(box.current, {
          theme: 'outline',
          size: 'large',
          text,
          locale: language,
          width: Math.min(400, Math.max(200, box.current.offsetWidth)),
        });
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [language, text]);

  if (!CLIENT_ID) return null;
  return failed ? (
    <div className="alert alert--bad" role="alert">
      {t('Không tải được đăng nhập Google. Vui lòng thử lại sau.', 'Could not load Google sign-in. Please try again later.')}
    </div>
  ) : (
    <div ref={box} />
  );
}

/** Đăng nhập với Google, kèm xác minh SĐT và OTP ở lần đầu tiên. */
export default function GoogleSignIn({ onDone }: { onDone: (user: User) => void }) {
  const { language, t, translateStored } = useLanguage();
  const { loginWithGoogle } = useAuth();
  const [step, setStep] = useState<'button' | 'phone' | 'otp'>('button');
  const [credential, setCredential] = useState('');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function send(data: Payload) {
    setBusy(true);
    setError('');
    try {
      onDone(await loginWithGoogle(data));
    } catch (err) {
      if (err instanceof ApiError && err.rule === 'GOOGLE_PHONE_REQUIRED') setStep('phone');
      else if (err instanceof ApiError && err.rule === 'OTP_REQUIRED') {
        setStep('otp');
        setOtp('');
      } else {
        setError(customerError(err, language));
      }
    } finally {
      setBusy(false);
    }
  }

  if (!CLIENT_ID) return null;

  function submitPhone(e: FormEvent) {
    e.preventDefault();
    const p = phone.replace(/\s/g, '');
    if (!PHONE_RE.test(p)) return setError(t('text194'));
    void send({ credential, phone: p });
  }

  function submitOtp(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(otp.trim())) return setError(t('Nhập mã OTP gồm 6 chữ số.', 'Enter the 6-digit code.'));
    void send({ credential, phone: phone.replace(/\s/g, ''), otp: otp.trim() });
  }

  const alert = error && (
    <div className="alert alert--bad" role="alert">
      {translateStored(error)}
    </div>
  );

  if (step === 'button') {
    return (
      <div className="stack-md">
        <p className="muted text-xs">{t('Hoặc đăng nhập bằng Google', 'Or continue with Google')}</p>
        <GoogleButton
          onCredential={(c) => {
            setCredential(c);
            void send({ credential: c });
          }}
        />
        {alert}
      </div>
    );
  }

  return (
    <form className="stack-md" onSubmit={step === 'phone' ? submitPhone : submitOtp} noValidate>
      {step === 'phone' ? (
        <div className="field">
          <label htmlFor="google-phone" className="field__label">
            {t('text263')}
          </label>
          <p className="field__hint">
            {t(
              'Lần đầu đăng nhập bằng Google, nhập số điện thoại để salon nối lịch hẹn cũ của bạn.',
              'First time with Google? Enter your phone number so the salon can link your appointments.',
            )}
          </p>
          <input
            id="google-phone"
            className="input"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="09xx xxx xxx"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>
      ) : (
        <div className="field">
          <label htmlFor="google-otp" className="field__label">
            {t('Mã OTP', 'Verification code')}
          </label>
          <p className="field__hint" role="status">
            {t(
              'Nhập mã 6 số vừa gửi tới số điện thoại này để xác nhận.',
              'Enter the 6-digit code sent to this phone number to verify.',
            )}
          </p>
          <input
            id="google-otp"
            className="input"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={otp}
            onChange={(e) => setOtp(e.target.value)}
          />
          <button
            type="button"
            className="btn-link"
            disabled={busy}
            onClick={() => void send({ credential, phone: phone.replace(/\s/g, '') })}
          >
            {t('Gửi lại mã', 'Resend code')}
          </button>
        </div>
      )}
      {alert}
      <div className="cluster">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {t('Tiếp tục', 'Continue')}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy}
          onClick={() => {
            setStep('button');
            setError('');
          }}
        >
          {t('Hủy', 'Cancel')}
        </button>
      </div>
    </form>
  );
}
