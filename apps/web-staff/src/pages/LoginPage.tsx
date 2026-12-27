import { FormEvent, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '@salon/shared/auth';
import { homeOf } from '../lib/nav';
import { ThemeToggle } from '@salon/shared/theme';
import { errMsg } from '../lib/util';
import { PasswordInput } from '../components/PasswordInput';
import { ErrorAlert } from '../components/ui';

const ROLE_NAMES = ['Chủ salon', 'Quản lý chi nhánh', 'Dev', 'Lễ tân', 'Stylist', 'Thợ phụ'];

export function LoginPage({ theme, onToggleTheme }: { theme: 'light' | 'dark'; onToggleTheme: () => void }) {
  const { user, login, logout } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errorSeq, setErrorSeq] = useState(0);
  const [busy, setBusy] = useState(false);

  if (user && user.role !== 'CUSTOMER') {
    return <Navigate to={user.mustChangePassword ? '/doi-mat-khau' : homeOf(user.role)} replace />;
  }

  function showError(msg: string) {
    setError(msg);
    setErrorSeq((n) => n + 1);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      showError('Nhập mã nhân viên và mật khẩu');
      return;
    }
    setBusy(true);
    try {
      const u = await login(username.trim(), password);
      if (u.role === 'CUSTOMER') {
        logout();
        showError('Tài khoản khách hàng không dùng được cổng nhân viên. Vui lòng đăng nhập trên trang dành cho khách.');
        return;
      }
      navigate(u.mustChangePassword ? '/doi-mat-khau' : homeOf(u.role), { replace: true });
    } catch (err) {
      showError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-shell">
      <section className="login-pane" aria-labelledby="login-title">
        <header className="login-top">
          <div className="login-brand">
            <span className="login-wordmark">Atelier</span>
            <span className="login-portal">Cổng nhân viên</span>
          </div>
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        </header>

        <main className="login-center">
          <form
            className="login-box"
            onSubmit={submit}
            noValidate
          >
            <div className="login-intro login-stagger-1">
              <h1 id="login-title" className="login-title">Đăng nhập</h1>
              <p className="login-sub">
                Nhập tài khoản được cấp để vào ca làm việc.
              </p>
            </div>

            <div className="login-fields login-stagger-2">
              <div className="field">
                <label htmlFor="login-username" className="lbl">Mã nhân viên hoặc tên đăng nhập</label>
                <input
                  id="login-username"
                  className="input login-input"
                  name="username"
                  autoComplete="username"
                  autoFocus
                  placeholder="ST-001, letan, owner…"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>

              <PasswordInput
                label="Mật khẩu"
                name="password"
                autoComplete="current-password"
                placeholder="Nhập mật khẩu"
                value={password}
                onChange={setPassword}
              />
            </div>

            {error && (
              <div key={errorSeq} className="login-shake">
                <ErrorAlert error={error} />
              </div>
            )}

            <button type="submit" className="btn btn-gold login-submit login-stagger-3" disabled={busy}>
              {busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
            </button>

            <p className="login-help login-stagger-3">
              Quên mật khẩu? <Link to="/quen-mat-khau">Xem hướng dẫn</Link> hoặc liên hệ quản trị hệ thống.
            </p>
          </form>
        </main>

        <footer className="login-foot">
          Atelier Luxury Haircare · TP.HCM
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
              Mỗi tài khoản mở đúng không gian công việc của mình.
            </p>
            <div className="login-role-line">
              {ROLE_NAMES.map((r, i) => (
                <span key={r}>
                  {i > 0 && <span className="login-dot" aria-hidden="true"> · </span>}
                  {r}
                </span>
              ))}
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
