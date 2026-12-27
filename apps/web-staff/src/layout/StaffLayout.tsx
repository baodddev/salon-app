import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useOutletContext } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { useAuth } from '@salon/shared/auth';
import {
  findActiveGroup,
  splitMobileNav,
  userInitials,
  visibleNavGroups,
  type NavIconId,
} from '../lib/nav';
import { ROLE_LABEL } from '../lib/labels';
import { Notifier } from '../components/Notifier';
import { AssistantPopup } from '../components/AssistantPopup';
import { Empty, ErrorAlert, Loading } from '../components/ui';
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

function formatTodayHeader(): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date());
  } catch {
    return '';
  }
}

const iconProps = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.65,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
};

function NavIcon({ id, className = 'nav-icon' }: { id: NavIconId; className?: string }) {
  switch (id) {
    case 'overview':
      return <svg {...iconProps} className={className}><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>;
    case 'calendar':
      return <svg {...iconProps} className={className}><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>;
    case 'work':
      return <svg {...iconProps} className={className}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
    case 'customers':
      return <svg {...iconProps} className={className}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>;
    case 'finance':
      return <svg {...iconProps} className={className}><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20M6 15h4" /></svg>;
    case 'catalog':
      return <svg {...iconProps} className={className}><path d="m7.5 4.27 9 5.15M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" /><path d="m3.3 7 8.7 5 8.7-5M12 22V12" /></svg>;
    case 'staff':
      return <svg {...iconProps} className={className}><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="11" r="2.2" /><path d="M6.5 17a3 3 0 0 1 5 0M15 9h3M15 13h3" /></svg>;
    case 'system':
      return <svg {...iconProps} className={className}><path d="M12 2 4 5v6c0 5 3.4 9.5 8 11 4.6-1.5 8-6 8-11V5l-8-3Z" /><path d="m9 12 2 2 4-4" /></svg>;
    case 'profile':
      return <svg {...iconProps} className={className}><circle cx="12" cy="8" r="4" /><path d="M4 20a8 8 0 0 1 16 0" /></svg>;
  }
}

function ThemeIcon({ theme }: { theme: 'light' | 'dark' }) {
  return theme === 'dark' ? (
    <svg {...iconProps} className="nav-icon"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></svg>
  ) : (
    <svg {...iconProps} className="nav-icon"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>
  );
}

function LogoutIcon() {
  return <svg {...iconProps} className="nav-icon"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg>;
}

function PinIcon() {
  return <svg {...iconProps} className="branch-pin"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" /></svg>;
}

function ChevronDownIcon() {
  return <svg {...iconProps} className="branch-chevron"><path d="m6 9 6 6 6-6" /></svg>;
}

function MoreIcon() {
  return <svg {...iconProps} className="nav-icon"><circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none" /></svg>;
}

function CloseIcon() {
  return <svg {...iconProps} className="nav-icon"><path d="M18 6 6 18M6 6l12 12" /></svg>;
}

interface BranchPillProps {
  owner: boolean;
  branches: Branch[];
  selectedBranch: Branch | null;
  loading: boolean;
  onSelect: (id: string) => void;
}

function BranchPill({ owner, branches, selectedBranch, loading, onSelect }: BranchPillProps) {
  if (!owner) {
    if (!selectedBranch) return null;
    return (
      <div className="branch-pill static" title={branchLabel(selectedBranch)}>
        <PinIcon />
        <span className="ellipsis">{selectedBranch.name}</span>
      </div>
    );
  }
  return (
    <div className="branch-pill">
      <PinIcon />
      <select
        className="branch-select"
        aria-label="Chi nhánh xem lịch và nhân viên"
        value={selectedBranch?.id ?? ''}
        disabled={!selectedBranch}
        onChange={(e) => onSelect(e.target.value)}
      >
        {!selectedBranch && <option value="">{loading ? 'Đang tải…' : 'Chưa có chi nhánh'}</option>}
        {branches.map((branch) => (
          <option key={branch.id} value={branch.id}>{branchLabel(branch)}</option>
        ))}
      </select>
      <ChevronDownIcon />
    </div>
  );
}

interface Props {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

interface ShellProps extends Props {
  branchContext?: StaffBranchContext;
  owner?: boolean;
  onSelectBranch?: (id: string) => void;
}

function SubnavTabs({ label, items, pathname }: { label: string; items: { to: string; label: string }[]; pathname: string }) {
  const navRef = useRef<HTMLElement>(null);
  const linkRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const mountedRef = useRef(false);
  const [bar, setBar] = useState<{ left: number; width: number; animate: boolean } | null>(null);

  const activeTo = items.find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`))?.to ?? items[0]?.to;

  useLayoutEffect(() => {
    const measure = (animate: boolean) => {
      const el = activeTo ? linkRefs.current[activeTo] : null;
      if (!el) {
        setBar(null);
        return;
      }
      setBar({ left: el.offsetLeft, width: el.offsetWidth, animate });
    };
    measure(mountedRef.current);
    mountedRef.current = true;
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure(mountedRef.current));
    ro.observe(nav);
    return () => ro.disconnect();
  }, [activeTo, items]);

  return (
    <nav ref={navRef} className={`subnav${bar ? ' has-indicator' : ''}`} aria-label={label}>
      {bar && (
        <span
          className={`subnav-indicator${bar.animate ? ' is-anim' : ''}`}
          aria-hidden="true"
          style={{
            width: `${bar.width}px`,
            transform: `translate3d(${bar.left}px, 0, 0)`,
          }}
        />
      )}
      {items.map((item) => (
        <NavLink
          key={item.to}
          ref={(el) => { linkRefs.current[item.to] = el; }}
          to={item.to}
          className="subnav-tab"
        >
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}

function StaffShell({ theme, onToggleTheme, branchContext, owner = false, onSelectBranch }: ShellProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!moreOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMoreOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  if (!user) return null;

  const groups = user.mustChangePassword ? [] : visibleNavGroups(user.role);
  const activeGroup = findActiveGroup(pathname, groups);
  const showSubnav = !user.mustChangePassword && activeGroup && activeGroup.items.length > 1;
  const { primary: mobilePrimary, overflow: mobileOverflow } = splitMobileNav(groups);
  const moreIsActive = mobileOverflow.some((g) => g.id === activeGroup?.id);
  const craft = user.role === 'STYLIST' || user.role === 'ASSISTANT';
  const initials = userInitials(user.name);
  const themeLabel = theme === 'dark' ? 'Chế độ sáng' : 'Chế độ tối';
  const todayText = formatTodayHeader();
  const topTitle = user.mustChangePassword
    ? 'Đổi mật khẩu'
    : activeGroup?.label ?? 'Atelier';

  function handleLogout() {
    setMoreOpen(false);
    logout();
    navigate('/dang-nhap', { replace: true });
  }

  return (
    <div className="shell">
      <a className="skip-link" href="#noi-dung">
        Bỏ qua menu
      </a>

      {/* Desktop editorial sidebar (248px) / Tablet compact icon rail (68px) */}
      <nav className="rail" aria-label={`Menu ${ROLE_LABEL[user.role].toLowerCase()}`}>
        <div className="rail-top">
          <div className="rail-brand">
            <span className="brand-word">Atelier</span>
            <span className="brand-sub">Luxury Haircare</span>
            <span className="brand-mark" aria-hidden="true">A</span>
          </div>

          <div className="rail-menu">
            {user.mustChangePassword ? (
              <NavLink to="/doi-mat-khau" className="rail-link" title="Đổi mật khẩu" aria-label="Đổi mật khẩu">
                <NavIcon id="system" />
                <span className="rail-text">Đổi mật khẩu</span>
              </NavLink>
            ) : groups.map((g) => {
              const isActive = activeGroup?.id === g.id;
              return (
                <Link
                  key={g.id}
                  to={g.defaultTo}
                  className={`rail-link${isActive ? ' active' : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={g.label}
                  title={g.label}
                >
                  <NavIcon id={g.icon} />
                  <span className="rail-text">{g.label}</span>
                </Link>
              );
            })}
          </div>
        </div>

        <div className="rail-foot">
          {user.mustChangePassword && (
            <p className="muted small rail-note" style={{ color: 'var(--accent-ink)' }}>
              Cần đổi mật khẩu tạm trước khi thao tác các trang khác.
            </p>
          )}
          {!user.mustChangePassword && craft && (
            <p className="muted small rail-note">Bạn chỉ thấy lịch, khách và hoa hồng của chính mình.</p>
          )}

          <NavLink
            to="/ho-so"
            className="rail-user"
            title={`${user.name} · ${ROLE_LABEL[user.role]}`}
            aria-label={`Hồ sơ của tôi (${user.name})`}
          >
            <span className="avatar-monogram" aria-hidden="true">{initials}</span>
            <span className="rail-user-meta">
              <span className="rail-user-name ellipsis">{user.name}</span>
              <span className="rail-user-role ellipsis">{ROLE_LABEL[user.role]}</span>
            </span>
          </NavLink>

          <div className="rail-actions">
            <button
              type="button"
              className="rail-action"
              onClick={onToggleTheme}
              aria-label="Chuyển chế độ sáng/tối"
              title={themeLabel}
            >
              <ThemeIcon theme={theme} />
              <span className="rail-text">{themeLabel}</span>
            </button>
            <button
              type="button"
              className="rail-action"
              onClick={handleLogout}
              aria-label="Đăng xuất"
              title="Đăng xuất"
            >
              <LogoutIcon />
              <span className="rail-text">Đăng xuất</span>
            </button>
          </div>
        </div>
      </nav>

      {/* Main workspace column */}
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <span className="topbar-brand">Atelier</span>
            <span className="topbar-title">{topTitle}</span>
            {branchContext && onSelectBranch && pathname !== '/chi-nhanh' && !pathname.startsWith('/chi-nhanh/') && (
              <BranchPill
                owner={owner}
                branches={branchContext.branches}
                selectedBranch={branchContext.selectedBranch}
                loading={branchContext.loading}
                onSelect={onSelectBranch}
              />
            )}
          </div>
          {todayText && <div className="topbar-date">{todayText}</div>}
        </header>

        {showSubnav && (
          <SubnavTabs label={`Mục trong ${activeGroup.label}`} items={activeGroup.items} pathname={pathname} />
        )}

        <main id="noi-dung" className="content" tabIndex={-1}>
          {branchContext ? <Outlet context={branchContext} /> : <Outlet />}
        </main>
      </div>

      {/* Mobile bottom navigation bar (<768px) */}
      {!user.mustChangePassword && (
        <nav className="bottom-nav" aria-label="Điều hướng nhanh">
          {mobilePrimary.map((g) => {
            const isActive = activeGroup?.id === g.id;
            return (
              <Link
                key={g.id}
                to={g.defaultTo}
                className={`bnav-item${isActive ? ' active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
              >
                <NavIcon id={g.icon} className="bnav-icon" />
                <span className="bnav-label">{g.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            className={`bnav-item${moreIsActive || moreOpen ? ' active' : ''}`}
            aria-expanded={moreOpen}
            aria-controls="mobile-more-sheet"
            onClick={() => setMoreOpen((open) => !open)}
          >
            <MoreIcon />
            <span className="bnav-label">Thêm</span>
          </button>
        </nav>
      )}

      {/* Mobile More Drawer / Bottom Sheet */}
      {!user.mustChangePassword && moreOpen && (
        <>
          <div className="more-backdrop" onClick={() => setMoreOpen(false)} aria-hidden="true" />
          <section
            id="mobile-more-sheet"
            className="more-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Menu bổ sung"
          >
            <span className="more-handle" aria-hidden="true" />
            <div className="more-head">
              <div className="more-user">
                <span className="avatar-monogram" aria-hidden="true">{initials}</span>
                <div className="more-user-meta">
                  <span className="rail-user-name ellipsis">{user.name}</span>
                  <span className="rail-user-role ellipsis">{ROLE_LABEL[user.role]}</span>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm icon-btn"
                aria-label="Đóng menu"
                onClick={() => setMoreOpen(false)}
              >
                <CloseIcon />
              </button>
            </div>

            {mobileOverflow.length > 0 && (
              <div className="more-list">
                {mobileOverflow.map((g) => {
                  const isActive = activeGroup?.id === g.id;
                  return (
                    <Link
                      key={g.id}
                      to={g.defaultTo}
                      className={`more-link${isActive ? ' active' : ''}`}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => setMoreOpen(false)}
                    >
                      <NavIcon id={g.icon} />
                      <span>{g.label}</span>
                    </Link>
                  );
                })}
              </div>
            )}

            <div className="more-foot">
              <button
                type="button"
                className="more-link"
                onClick={onToggleTheme}
                aria-label="Chuyển chế độ sáng/tối"
              >
                <ThemeIcon theme={theme} />
                <span>{themeLabel}</span>
              </button>
              <button type="button" className="more-link danger" onClick={handleLogout}>
                <LogoutIcon />
                <span>Đăng xuất</span>
              </button>
            </div>
          </section>
        </>
      )}

      {!user.mustChangePassword && (
        branchContext?.selectedBranch
          ? <Notifier key={branchContext.selectedBranch.id} branchId={branchContext.selectedBranch.id} />
          : user.role !== 'OWNER' && user.role !== 'BRANCH_MANAGER' && user.role !== 'RECEPTIONIST'
            ? <Notifier />
            : null
      )}

      {!user.mustChangePassword && (
        <AssistantPopup
          branchId={branchContext?.selectedBranch?.id ?? null}
          branchName={branchContext?.selectedBranch?.name ?? null}
        />
      )}
    </div>
  );
}

function BranchShell({ owner, accountId, theme, onToggleTheme }: Props & { owner: boolean; accountId: number }) {
  const key = `salon.staff.branch.${accountId}`;
  const [preferred, setPreferred] = useState(() => {
    try { return owner ? localStorage.getItem(key) : null; } catch { return null; }
  });
  const load = useLoad(async () => {
    if (owner) return api<Branch[]>('/branches/all');
    const { branch } = await api<{ branch: Branch | null }>('/employees/me');
    if (!branch) throw new Error('Tài khoản chưa được phân công chi nhánh.');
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

  const branchContext: StaffBranchContext = {
    branches, selectedBranch, error: load.error, loading: load.loading, reloadBranches: load.reload,
  };

  return (
    <StaffShell
      theme={theme}
      onToggleTheme={onToggleTheme}
      branchContext={branchContext}
      owner={owner}
      onSelectBranch={selectBranch}
    />
  );
}

/** Khung chính: sidebar biên tập trên desktop, icon rail trên tablet, bottom nav trên mobile. */
export function StaffLayout({ theme, onToggleTheme }: Props) {
  const { user } = useAuth();
  if (!user) return null;
  if (!user.mustChangePassword && (user.role === 'OWNER' || user.role === 'BRANCH_MANAGER' || user.role === 'RECEPTIONIST')) {
    return (
      <BranchShell
        key={`${user.accountId}:${user.role}`}
        owner={user.role === 'OWNER'}
        accountId={user.accountId}
        theme={theme}
        onToggleTheme={onToggleTheme}
      />
    );
  }
  return <StaffShell theme={theme} onToggleTheme={onToggleTheme} />;
}
