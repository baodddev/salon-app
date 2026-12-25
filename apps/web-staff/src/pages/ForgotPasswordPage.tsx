import { Link } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { useLoad } from '../lib/util';
import { ThemeToggle } from '@salon/shared/theme';
import { ErrorAlert } from '../components/ui';

interface SalonInfo { name: string; hotline: string; address: string }

/** Nhân viên quên mật khẩu: không tự cấp lại, liên hệ chủ salon hoặc quản trị hệ thống. */
export function ForgotPasswordPage({ theme, onToggleTheme }: { theme: 'light' | 'dark'; onToggleTheme: () => void }) {
  const info = useLoad(() => api<SalonInfo>('/salon-info'));
  return (
    <div className="login-shell">
      <section className="login-pane" aria-labelledby="fp-title">
        <header className="login-top">
          <div className="login-brand">
            <span className="login-wordmark">Atelier</span>
            <span className="login-portal">Cổng nhân viên</span>
          </div>
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        </header>

        <main className="login-center">
          <div className="login-box">
            <div className="login-intro login-stagger-1">
              <h1 id="fp-title" className="login-title">Quên mật khẩu</h1>
              <p className="login-sub">
                Vì lý do bảo mật, tài khoản nhân viên không tự đặt lại qua mạng. Hãy liên hệ chủ salon hoặc Dev / quản trị hệ thống để được cấp mật khẩu tạm.
              </p>
            </div>

            <ErrorAlert error={info.error} />

            <dl className="fp-info login-stagger-2">
              <div className="fp-row">
                <dt>Salon</dt>
                <dd>{info.data?.name ?? '…'}</dd>
              </div>
              <div className="fp-row">
                <dt>Hotline</dt>
                <dd>{info.data?.hotline ?? '…'}</dd>
              </div>
              <div className="fp-row">
                <dt>Địa chỉ</dt>
                <dd>{info.data?.address ?? '…'}</dd>
              </div>
            </dl>

            <p className="login-help login-stagger-2">
              Sau khi nhận mật khẩu tạm, bạn sẽ đổi mật khẩu mới ngay ở lần đăng nhập kế tiếp. Khách hàng vui lòng đặt lại mật khẩu trên trang dành cho khách.
            </p>

            <div className="login-stagger-3">
              <Link className="btn btn-outline login-back" to="/dang-nhap">‹ Quay lại đăng nhập</Link>
            </div>
          </div>
        </main>

        <footer className="login-foot">
          Atelier · 2 chi nhánh tại TP.HCM
        </footer>
      </section>

      <aside className="login-media" aria-label="Không gian Atelier">
        <div className="login-frame">
          <img
            src="/images/salon-space.jpg"
            alt="Không gian nội thất salon tóc Atelier"
            className="login-photo"
          />
          <div className="login-scrim" aria-hidden="true" />
          <div className="login-caption">
            <p className="login-caption-line">
              Bảo vệ tài khoản nhân viên và dữ liệu khách hàng.
            </p>
            <div className="login-role-line">
              Cấp lại qua Chủ salon · Dev / Hệ thống
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
