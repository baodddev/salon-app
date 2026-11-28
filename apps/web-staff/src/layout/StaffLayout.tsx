import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate, useOutletContext } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { useAuth } from '@salon/shared/auth';
import { NAV } from '../lib/nav';
import { ROLE_LABEL } from '../lib/labels';
import { ThemeToggle } from '@salon/shared/theme';
import { Notifier } from '../components/Notifier';
import { Empty, ErrorAlert, Field, Loading } from '../components/ui';
import { useLoad } from '../lib/util';

export interface Branch {
  id: number;
  code: string;
  name: string;
  address: string;
  phone: string | null;
  openTime: string;
  closeTime: string;
  status: 'ACTIVE' | 'INACTIVE';
}

export function branchLabel(branch: Branch) {
  return branch.status === 'ACTIVE' ? branch.name : `${branch.name} (Ngừng hoạt động)`;
}

interface StaffBranchContext {
  branches: Branch[];
  selectedBranch: Branch | null;
  loading: boolean;
  error: string | null;
  reloadBranches: () => Promise<unknown>;
}

export function useStaffBranch() {
  return useOutletContext<StaffBranchContext | undefined>() ?? {
    branches: [], selectedBranch: null, loading: false, error: null, reloadBranches: async () => {},
  };
}

export function BranchStatus({ loading, error, reloadBranches }: StaffBranchContext) {
  if (error) return <><ErrorAlert error={error} /><button type="button" className="btn btn-outline" onClick={reloadBranches}>Tải lại chi nhánh</button></>;
  if (loading) return <Loading />;
  return <Empty>Chưa có chi nhánh.</Empty>;
}

function BranchOutlet({ owner, accountId }: { owner: boolean; accountId: number }) {
  const key = `salon.staff.branch.${accountId}`;
  const [preferred, setPreferred] = useState(() => {
    try { return owner ? localStorage.getItem(key) : null; } catch { return null; }
  });
  const load = useLoad(async () => {
    if (owner) return api<Branch[]>('/branches/all');
    const { branch } = await api<{ branch: Branch | null }>('/employees/me');
    if (!branch) throw new Error('Tài khoản lễ tân chưa được phân công chi nhánh.');
    return [branch];
  });
  const branches = load.data ?? [];
  const selectedBranch = branches.find((branch) => String(branch.id) === preferred)
    ?? branches.find((branch) => branch.status === 'ACTIVE') ?? branches[0] ?? null;

  function selectBranch(id: string) {
    if (!branches.some((branch) => String(branch.id) === id)) return;
    setPreferred(id);
    try { localStorage.setItem(key, id); } catch { /* Giữ lựa chọn trong phiên. */ }
  }

  useEffect(() => {
    if (!owner || !load.data || !selectedBranch) return;
    try {
      const stored = localStorage.getItem(key);
      if (!load.data.some((branch) => String(branch.id) === stored)) {
        localStorage.setItem(key, String(selectedBranch.id));
      }
    } catch { /* Giữ lựa chọn trong phiên. */ }
  }, [owner, key, load.data, selectedBranch]);

  const context: StaffBranchContext = {
    branches, selectedBranch, error: load.error, loading: load.loading, reloadBranches: load.reload,
  };
  return (
    <>
      {owner && (
        <header style={{ marginBottom: 16, maxWidth: 400 }}>
          <Field label="Chi nhánh xem lịch và nhân viên">
            <select className="input" value={selectedBranch?.id ?? ''} disabled={!selectedBranch} onChange={(e) => selectBranch(e.target.value)}>
              {!selectedBranch && <option value="">{load.loading ? 'Đang tải…' : 'Chưa có chi nhánh'}</option>}
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branchLabel(branch)}</option>)}
            </select>
          </Field>
        </header>
      )}
      <Outlet context={context} />
      {selectedBranch && <Notifier key={selectedBranch.id} branchId={selectedBranch.id} />}
    </>
  );
}

interface Props {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

/** Khung chính: thanh điều hướng bên trái (xếp lên trên khi màn hình hẹp) + vùng nội dung. */
export function StaffLayout({ theme, onToggleTheme }: Props) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  if (!user) return null;
  const items = user.mustChangePassword
    ? [{ to: '/doi-mat-khau', label: 'Đổi mật khẩu', roles: [user.role] }]
    : NAV.filter((n) => n.roles.includes(user.role));
  const craft = user.role === 'STYLIST' || user.role === 'ASSISTANT';

  return (
    <div className="shell">
      <a className="skip-link" href="#noi-dung">
        Bỏ qua menu
      </a>
      <nav className="rail" aria-label={`Menu ${ROLE_LABEL[user.role].toLowerCase()}`}>
        <div className="rail-brand">
          <div className="brand">Atelier</div>
          <NavLink to="/ho-so" className="small" style={{ color: 'inherit', textDecoration: 'none' }} title="Hồ sơ của tôi">
            <span className="muted">{user.name} · {ROLE_LABEL[user.role]}</span>
          </NavLink>
        </div>
        <div className="rail-menu">
          {items.map((n) => (
            <NavLink key={n.to} to={n.to} className="rail-link">
              {n.label}
            </NavLink>
          ))}
        </div>
        {user.mustChangePassword && <p className="muted small rail-note" style={{ color: 'var(--gold)' }}>Bạn cần đổi mật khẩu trước khi thao tác các trang khác.</p>}
        {!user.mustChangePassword && craft && <p className="muted small rail-note">Bạn chỉ thấy lịch, khách và hoa hồng của chính mình.</p>}
        <div className="rail-foot">
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              logout();
              navigate('/dang-nhap', { replace: true });
            }}
          >
            Đăng xuất
          </button>
        </div>
      </nav>
      <main id="noi-dung" className="content" tabIndex={-1}>
        {!user.mustChangePassword && (user.role === 'OWNER' || user.role === 'RECEPTIONIST')
          ? <BranchOutlet key={`${user.accountId}:${user.role}`} owner={user.role === 'OWNER'} accountId={user.accountId} />
          : <Outlet />}
      </main>
      {!user.mustChangePassword && user.role !== 'OWNER' && user.role !== 'RECEPTIONIST' && <Notifier />}
    </div>
  );
}
