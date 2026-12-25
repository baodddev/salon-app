import type { Role } from '@salon/shared/auth';

export type NavIconId =
  | 'overview'
  | 'calendar'
  | 'customers'
  | 'finance'
  | 'catalog'
  | 'staff'
  | 'system'
  | 'work'
  | 'profile';

export interface NavItem {
  to: string;
  label: string;
  roles: Role[];
}

export interface NavGroup {
  id: string;
  label: string;
  icon: NavIconId;
  items: NavItem[];
}

export interface VisibleNavGroup {
  id: string;
  label: string;
  icon: NavIconId;
  defaultTo: string;
  items: NavItem[];
}

const DESK: Role[] = ['OWNER', 'BRANCH_MANAGER', 'RECEPTIONIST'];
const OWNER: Role[] = ['OWNER'];
const SYSTEM: Role[] = ['OWNER', 'DEV'];
const SYSTEM_DESK: Role[] = ['OWNER', 'DEV', 'BRANCH_MANAGER', 'RECEPTIONIST'];
const CRAFT: Role[] = ['STYLIST', 'ASSISTANT'];
const PAID: Role[] = ['BRANCH_MANAGER', 'RECEPTIONIST', 'STYLIST', 'ASSISTANT'];
const CONSULT: Role[] = ['OWNER', 'BRANCH_MANAGER', 'RECEPTIONIST', 'STYLIST'];
const ALL_STAFF: Role[] = ['OWNER', 'DEV', 'BRANCH_MANAGER', 'RECEPTIONIST', 'STYLIST', 'ASSISTANT'];

/** Nhóm menu thanh bên theo nghiệp vụ; các mục con hiện thành tab ngang trong trang. */
export const NAV_GROUPS: NavGroup[] = [
  {
    id: 'tong-quan',
    label: 'Tổng quan',
    icon: 'overview',
    items: [
      { to: '/tong-quan', label: 'Tổng quan', roles: OWNER },
    ],
  },
  {
    id: 'lich-quay',
    label: 'Lịch & Quầy',
    icon: 'calendar',
    items: [
      { to: '/lich-hom-nay', label: 'Lịch hôm nay', roles: DESK },
      { to: '/lich-theo-tho', label: 'Lịch theo thợ', roles: DESK },
      { to: '/phuc-vu', label: 'Đang phục vụ', roles: DESK },
      { to: '/hang-cho-walk-in', label: 'Hàng chờ walk-in', roles: DESK },
      { to: '/cham-cong', label: 'Chấm công tại quầy', roles: DESK },
      { to: '/dieu-khien-tablet', label: 'Điều khiển Tablet', roles: DESK },
    ],
  },
  {
    id: 'cong-viec',
    label: 'Công việc',
    icon: 'work',
    items: [
      { to: '/ngay-cua-toi', label: 'Ngày của tôi', roles: CRAFT },
      { to: '/ca-cua-toi', label: 'Ca làm việc', roles: CRAFT },
      { to: '/cham-cong-nhanh', label: 'Quét QR chấm công', roles: PAID },
      { to: '/tac-pham', label: 'Ảnh tác phẩm', roles: ['STYLIST'] },
    ],
  },
  {
    id: 'khach-hang',
    label: 'Khách hàng',
    icon: 'customers',
    items: [
      { to: '/khach-hang', label: 'Khách hàng', roles: DESK },
      { to: '/cham-soc-quay-lai', label: 'Chăm sóc & Waitlist', roles: DESK },
      { to: '/tu-van', label: 'Tư vấn', roles: CONSULT },
      { to: '/khieu-nai', label: 'Khiếu nại', roles: DESK },
      { to: '/danh-gia', label: 'Đánh giá', roles: OWNER },
    ],
  },
  {
    id: 'tai-chinh',
    label: 'Tài chính',
    icon: 'finance',
    items: [
      { to: '/hoa-don', label: 'Hóa đơn', roles: DESK },
      { to: '/chot-ket', label: 'Chốt két tiền mặt', roles: DESK },
      { to: '/duyet-giam-gia', label: 'Duyệt giảm giá', roles: DESK },
      { to: '/hoa-hong', label: 'Hoa hồng', roles: OWNER },
      { to: '/luong', label: 'Bảng lương', roles: OWNER },
      { to: '/chi-phi', label: 'Chi phí vận hành', roles: OWNER },
    ],
  },
  {
    id: 'dich-vu-kho',
    label: 'Dịch vụ & Kho',
    icon: 'catalog',
    items: [
      { to: '/dich-vu', label: 'Dịch vụ & giá', roles: OWNER },
      { to: '/khuyen-mai', label: 'Khuyến mãi', roles: OWNER },
      { to: '/kho', label: 'Kho', roles: DESK },
      { to: '/thiet-bi', label: 'Thiết bị', roles: OWNER },
    ],
  },
  {
    id: 'nhan-su',
    label: 'Nhân sự',
    icon: 'staff',
    items: [
      { to: '/nhan-vien', label: 'Nhân viên', roles: OWNER },
      { to: '/ca-lam', label: 'Ca làm việc', roles: OWNER },
      { to: '/chi-nhanh', label: 'Chi nhánh', roles: OWNER },
    ],
  },
  {
    id: 'he-thong',
    label: 'Hệ thống',
    icon: 'system',
    items: [
      { to: '/tai-khoan', label: 'Tài khoản nhân viên', roles: SYSTEM },
      { to: '/yeu-cau-mat-khau', label: 'Yêu cầu mật khẩu', roles: SYSTEM_DESK },
      { to: '/nhat-ky', label: 'Nhật ký thao tác', roles: SYSTEM },
    ],
  },
  {
    id: 'ca-nhan',
    label: 'Cá nhân',
    icon: 'profile',
    items: [
      { to: '/hoa-hong-cua-toi', label: 'Hoa hồng của tôi', roles: CRAFT },
      { to: '/luong-cua-toi', label: 'Lương của tôi', roles: PAID },
      { to: '/ho-so', label: 'Hồ sơ của tôi', roles: ALL_STAFF },
    ],
  },
];

export function visibleNavGroups(role: Role): VisibleNavGroup[] {
  return NAV_GROUPS.flatMap((group) => {
    const items = group.items.filter((item) => item.roles.includes(role));
    if (items.length === 0) return [];
    return [{
      id: group.id,
      label: items.length === 1 ? items[0].label : group.label,
      icon: group.icon,
      defaultTo: items[0].to,
      items,
    }];
  });
}

export function findActiveGroup(pathname: string, groups: VisibleNavGroup[]): VisibleNavGroup | undefined {
  return groups.find((group) =>
    group.items.some((item) => pathname === item.to || pathname.startsWith(`${item.to}/`)));
}

export function splitMobileNav(groups: VisibleNavGroup[]): {
  primary: VisibleNavGroup[];
  overflow: VisibleNavGroup[];
} {
  return {
    primary: groups.slice(0, 4),
    overflow: groups.slice(4),
  };
}

export function userInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AT';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function homeOf(role: Role): string {
  if (role === 'OWNER') return '/tong-quan';
  if (role === 'DEV') return '/tai-khoan';
  if (role === 'BRANCH_MANAGER' || role === 'RECEPTIONIST') return '/lich-hom-nay';
  return '/ngay-cua-toi';
}
