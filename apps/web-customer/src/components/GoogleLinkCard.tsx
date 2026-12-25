import { useState } from 'react';
import { api } from '@salon/shared/api';
import { useLanguage } from '../lib/language';
import { customerError } from '../lib/errors';
import { GoogleButton, googleEnabled } from './GoogleSignIn';

/** Liên kết tài khoản Google để đăng nhập nhanh hơn. Ẩn khi chưa cấu hình VITE_GOOGLE_CLIENT_ID. */
export default function GoogleLinkCard({ linked: initial }: { linked: boolean }) {
  const { language, t } = useLanguage();
  const [linked, setLinked] = useState(initial);
  const [changing, setChanging] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (!googleEnabled) return null;

  async function link(credential: string) {
    setMsg(null);
    try {
      await api('/auth/google/link', { body: { credential } });
      setLinked(true);
      setChanging(false);
      setMsg({
        ok: true,
        text: t('Đã liên kết. Lần sau bạn có thể đăng nhập bằng Google.', 'Linked. You can sign in with Google next time.'),
      });
    } catch (err) {
      setMsg({ ok: false, text: customerError(err, language) });
    }
  }

  return (
    <section className="surface-panel stack-md" aria-labelledby="google-link-title">
      <h2 id="google-link-title">{t('Đăng nhập bằng Google', 'Sign in with Google')}</h2>
      <p className="muted text-sm">
        {linked
          ? t('Tài khoản đã liên kết với Google.', 'Your account is linked to Google.')
          : t('Liên kết Google để lần sau đăng nhập nhanh mà không cần nhớ mật khẩu.', 'Link Google to sign in faster without a password.')}
      </p>
      {msg && (
        <div className={`alert ${msg.ok ? 'alert--ok' : 'alert--bad'}`} role={msg.ok ? 'status' : 'alert'}>
          {msg.text}
        </div>
      )}
      {!linked || changing ? (
        <GoogleButton text={linked ? 'continue_with' : 'signin_with'} onCredential={link} />
      ) : (
        <div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setChanging(true)}>
            {t('Đổi tài khoản Google', 'Use another Google account')}
          </button>
        </div>
      )}
    </section>
  );
}
