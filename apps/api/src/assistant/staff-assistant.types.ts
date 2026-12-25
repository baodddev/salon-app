import { IsIn, IsInt, IsNotEmpty, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { DESK_ROLES, Role } from '../common/enums';

export class AssistantQueryDto {
  @IsString()
  @IsNotEmpty({ message: 'Vui lòng nhập yêu cầu' })
  @MaxLength(500)
  message: string;

  @IsOptional()
  @IsInt()
  branchId?: number | null;
}

export class AssistantConfirmDto {
  @IsIn(['CREATE_APPOINTMENT', 'CHECK_IN', 'APPROVE_LEAVE', 'REJECT_LEAVE'])
  actionType: 'CREATE_APPOINTMENT' | 'CHECK_IN' | 'APPROVE_LEAVE' | 'REJECT_LEAVE';

  @IsObject()
  payload: Record<string, any>;
}

export interface AssistantRowAction {
  label: string;
  tone?: 'primary' | 'ghost';
  confirm?: { actionType: AssistantConfirmDto['actionType']; payload: Record<string, any> };
  to?: string;
  prompt?: string;
}

export interface AssistantCardRow {
  label: string;
  value: string;
  tone?: 'ok' | 'warn' | 'bad' | 'info' | 'muted';
  actions?: AssistantRowAction[];
}

export interface AssistantCard {
  title: string;
  subtitle?: string;
  rows: AssistantCardRow[];
}

export interface AssistantConfirmation {
  actionType: AssistantConfirmDto['actionType'];
  title: string;
  fields: { label: string; value: string }[];
  warning?: string;
  confirmLabel: string;
  payload: Record<string, any>;
}

export interface AssistantResponse {
  reply: string;
  mode: 'fast' | 'llm';
  elapsedMs: number;
  cards?: AssistantCard[];
  confirmation?: AssistantConfirmation;
  links?: { label: string; to: string }[];
  suggestions?: string[];
}

export function quickActionsFor(role: Role): { label: string; command: string }[] {
  if (role === Role.OWNER) {
    return [
      { label: 'Doanh thu hôm nay', command: '/doanh-thu' },
      { label: 'Hàng sắp hết', command: '/sap-het' },
      { label: 'Dự báo hết thuốc', command: '/du-bao-kho' },
      { label: 'Cảnh báo bất thường', command: '/bat-thuong' },
      { label: 'Duyệt nghỉ phép', command: '/don-nghi' },
      { label: 'Ghế trống', command: '/ghe-trong' },
    ];
  }
  if (DESK_ROLES.includes(role)) {
    return [
      { label: 'Lịch hôm nay', command: '/lich-hom-nay' },
      { label: 'Ghế trống', command: '/ghe-trong' },
      { label: 'Đang phục vụ', command: '/dang-phuc-vu' },
      { label: 'Hàng chờ walk-in', command: '/walk-in' },
    ];
  }
  return [
    { label: 'Lịch hôm nay của tôi', command: '/ngay-cua-toi' },
    { label: 'Hoa hồng tháng này', command: '/hoa-hong' },
    { label: 'Ca làm của tôi', command: 'ca của tôi' },
  ];
}

export function navShortcutsFor(role: Role): { label: string; to: string }[] {
  if (role === Role.OWNER) {
    return [
      { label: 'Tổng quan', to: '/tong-quan' },
      { label: 'Lịch hôm nay', to: '/lich-hom-nay' },
      { label: 'Hóa đơn', to: '/hoa-don' },
      { label: 'Kho', to: '/kho' },
      { label: 'Ca làm việc', to: '/ca-lam' },
      { label: 'Bảng lương', to: '/luong' },
    ];
  }
  if (DESK_ROLES.includes(role)) {
    return [
      { label: 'Lịch hôm nay', to: '/lich-hom-nay' },
      { label: 'Đang phục vụ', to: '/phuc-vu' },
      { label: 'Hàng chờ walk-in', to: '/hang-cho-walk-in' },
      { label: 'Hóa đơn', to: '/hoa-don' },
      { label: 'Khách hàng', to: '/khach-hang' },
      { label: 'Kho', to: '/kho' },
    ];
  }
  return [
    { label: 'Ngày của tôi', to: '/ngay-cua-toi' },
    { label: 'Ca làm việc', to: '/ca-cua-toi' },
    { label: 'Hoa hồng của tôi', to: '/hoa-hong-cua-toi' },
    { label: 'Lương của tôi', to: '/luong-cua-toi' },
  ];
}

export const APPT_STATUS_VI: Record<string, string> = {
  BOOKED: 'Đã đặt',
  CONFIRMED: 'Đã xác nhận',
  LATE: 'Đến trễ',
  CHECKED_IN: 'Đã check-in',
  IN_SERVICE: 'Đang phục vụ',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
  NO_SHOW: 'Vắng mặt',
};

