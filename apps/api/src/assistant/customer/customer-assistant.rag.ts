import { LOYALTY_TIERS, VND_PER_POINT_EARNED, VND_PER_POINT_REDEEMED } from '../../loyalty/loyalty.engine';
import {
  PublicBranchView,
  PublicClosedDayView,
  PublicServiceView,
  PublicStylistView,
} from './customer-assistant.types';

export interface RawSalonInfo {
  name: string;
  openTime: string;
  closeTime: string;
  hotline: string;
  address: string;
  cancelLockHours: number;
  graceMinutes: number;
  depositRate: number;
  depositMinAmount: number;
  depositHoldHours: number;
  checkInEarlyMinutes: number;
}

export interface PublicSalonContext {
  info: {
    name: string;
    openTime: string;
    closeTime: string;
    hotline: string | null;
    address: string | null;
    cancelLockHours: number;
    graceMinutes: number;
    checkInEarlyMinutes: number;
  };
  services: PublicServiceView[];
  branches: PublicBranchView[];
  stylists: PublicStylistView[];
  closedDays: PublicClosedDayView[];
  loyaltyPolicy: {
    tiers: typeof LOYALTY_TIERS;
    vndPerPointEarned: number;
    vndPerPointRedeemed: number;
  };
}

export function isPlaceholder(value: string | null | undefined): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return !trimmed || (trimmed.startsWith('[') && trimmed.endsWith(']'));
}

export function resolveSalonHotline(
  info: Pick<RawSalonInfo, 'hotline'> | null | undefined,
  branches: Pick<PublicBranchView, 'phone'>[],
): string | null {
  if (info && !isPlaceholder(info.hotline)) return info.hotline.trim();
  const found = branches.find((b) => !isPlaceholder(b.phone))?.phone;
  return found ? found.trim() : null;
}

export function resolveSalonAddress(
  info: Pick<RawSalonInfo, 'address'> | null | undefined,
  branches: Pick<PublicBranchView, 'address'>[],
): string | null {
  if (info && !isPlaceholder(info.address)) return info.address.trim();
  const found = branches.find((b) => !isPlaceholder(b.address))?.address;
  return found ? found.trim() : null;
}

export function depositRatePercent(rate: number | undefined | null): number {
  if (typeof rate !== 'number' || Number.isNaN(rate)) return 20;
  return rate <= 1 ? Math.round(rate * 100) : Math.round(rate);
}

/** Explicit public allowlist cho dịch vụ — KHÔNG spread entity để tránh lộ trường nội bộ. */
export function projectPublicService(raw: Record<string, any>): PublicServiceView {
  return {
    id: Number(raw.id),
    name: String(raw.name ?? ''),
    category: String(raw.category ?? ''),
    audience: String(raw.audience ?? 'ALL'),
    basePrice: Number(raw.basePrice ?? 0),
    priceFrom: Boolean(raw.priceFrom),
    durationMinutes: Number(raw.durationMinutes ?? 0),
    description: typeof raw.description === 'string' ? raw.description : null,
  };
}

/** Explicit public allowlist cho chi nhánh — loại bỏ code, status, timestamps. */
export function projectPublicBranch(raw: Record<string, any>): PublicBranchView {
  const rawPhone = typeof raw.phone === 'string' ? raw.phone.trim() : null;
  return {
    id: Number(raw.id),
    name: String(raw.name ?? ''),
    address: String(raw.address ?? ''),
    phone: rawPhone && !isPlaceholder(rawPhone) ? rawPhone : null,
    openTime: String(raw.openTime ?? '08:00'),
    closeTime: String(raw.closeTime ?? '20:00'),
  };
}

export function projectPublicStylist(raw: Record<string, any>): PublicStylistView {
  return {
    id: Number(raw.id),
    fullName: String(raw.fullName ?? ''),
    level: String(raw.level ?? ''),
    bio: typeof raw.bio === 'string' ? raw.bio : null,
    branchId: raw.branchId != null ? Number(raw.branchId) : null,
    skills: Array.isArray(raw.skills)
      ? raw.skills.map((s: any) => ({
          id: Number(s.id),
          name: String(s.name ?? ''),
          category: String(s.category ?? ''),
        }))
      : [],
  };
}

export function projectPublicClosedDay(raw: Record<string, any>): PublicClosedDayView {
  return {
    date: String(raw.date ?? ''),
    reason: String(raw.reason ?? ''),
    branchId: raw.branch?.id != null ? Number(raw.branch.id) : raw.branchId != null ? Number(raw.branchId) : null,
  };
}

export function buildPublicContext(input: {
  info: RawSalonInfo;
  services: Record<string, any>[];
  branches: Record<string, any>[];
  stylists: Record<string, any>[];
  closedDays: Record<string, any>[];
}): PublicSalonContext {
  const branches = input.branches.map(projectPublicBranch);
  return {
    info: {
      name: input.info.name,
      openTime: input.info.openTime,
      closeTime: input.info.closeTime,
      hotline: resolveSalonHotline(input.info, branches),
      address: resolveSalonAddress(input.info, branches),
      cancelLockHours: input.info.cancelLockHours,
      graceMinutes: input.info.graceMinutes,
      checkInEarlyMinutes: input.info.checkInEarlyMinutes,
    },
    services: input.services.map(projectPublicService),
    branches,
    stylists: input.stylists.map(projectPublicStylist),
    closedDays: input.closedDays.map(projectPublicClosedDay),
    loyaltyPolicy: {
      tiers: LOYALTY_TIERS,
      vndPerPointEarned: VND_PER_POINT_EARNED,
      vndPerPointRedeemed: VND_PER_POINT_REDEEMED,
    },
  };
}

export function serializeGroundingForLlm(ctx: PublicSalonContext, maxServices = 35): string {
  const fmtVnd = (n: number) => `${Math.round(n).toLocaleString('vi-VN')} ₫`;
  const lines: string[] = [
    `Salon: ${ctx.info.name} | Giờ mở cửa: ${ctx.info.openTime}-${ctx.info.closeTime}`,
    `Hotline: ${ctx.info.hotline ?? 'Chưa cập nhật'} | Địa chỉ: ${ctx.info.address ?? 'Xem danh sách chi nhánh'}`,
    `Chính sách hủy/đổi: báo trước tối thiểu ${ctx.info.cancelLockHours} giờ; đến trễ ân hạn ${ctx.info.graceMinutes} phút; check-in sớm tối đa ${ctx.info.checkInEarlyMinutes} phút.`,
    'Chi nhánh:',
    ...ctx.branches.map((b) => `- [${b.id}] ${b.name}: ${b.address}${b.phone ? ` | SĐT: ${b.phone}` : ''} (${b.openTime}-${b.closeTime})`),
    'Dịch vụ ACTIVE:',
    ...ctx.services.slice(0, maxServices).map(
      (s) =>
        `- [${s.id}] ${s.name} (${s.category}/${s.audience}): ${s.priceFrom ? 'từ ' : ''}${fmtVnd(s.basePrice)}, ${s.durationMinutes} phút${s.description ? ` — ${s.description.slice(0, 120)}` : ''}`,
    ),
    'Stylist:',
    ...ctx.stylists.slice(0, 20).map(
      (st) => `- [${st.id}] ${st.fullName} (${st.level})${st.branchId ? ` [CN ${st.branchId}]` : ''}: ${st.skills.map((k) => k.name).join(', ')}`,
    ),
  ];
  if (ctx.closedDays.length) {
    lines.push(
      'Ngày nghỉ sắp tới:',
      ...ctx.closedDays.slice(0, 10).map((d) => `- ${d.date}: ${d.reason}${d.branchId ? ` [CN ${d.branchId}]` : ''}`),
    );
  }
  lines.push(
    `Hạng thành viên: ${ctx.loyaltyPolicy.tiers.map((t) => `${t.label} (từ ${fmtVnd(t.minSpend)})`).join(', ')}; tích 1 điểm / ${fmtVnd(ctx.loyaltyPolicy.vndPerPointEarned)}, đổi 1 điểm = ${fmtVnd(ctx.loyaltyPolicy.vndPerPointRedeemed)}.`,
  );
  return lines.join('\n');
}
