import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { PHONE_RE } from '../../common/validation';

export type ChatLanguage = 'vi' | 'en';

export type CustomerIntent =
  | 'SERVICE_INFO'
  | 'BRANCH_INFO'
  | 'POLICY_INFO'
  | 'STYLIST_INFO'
  | 'CONSULT'
  | 'CHECK_AVAILABILITY'
  | 'BOOK_APPOINTMENT'
  | 'MY_APPOINTMENTS'
  | 'CANCEL_APPOINTMENT'
  | 'RESCHEDULE_APPOINTMENT'
  | 'MY_LOYALTY'
  | 'HUMAN_HANDOFF'
  | 'RESET_DRAFT'
  | 'GREETING'
  | 'HELP';

export const ALLOWED_CUSTOMER_INTENTS: readonly CustomerIntent[] = [
  'SERVICE_INFO',
  'BRANCH_INFO',
  'POLICY_INFO',
  'STYLIST_INFO',
  'CONSULT',
  'CHECK_AVAILABILITY',
  'BOOK_APPOINTMENT',
  'MY_APPOINTMENTS',
  'CANCEL_APPOINTMENT',
  'RESCHEDULE_APPOINTMENT',
  'MY_LOYALTY',
  'HUMAN_HANDOFF',
  'RESET_DRAFT',
  'GREETING',
  'HELP',
] as const;

export type CustomerActionType = 'CREATE_APPOINTMENT' | 'CANCEL_APPOINTMENT' | 'RESCHEDULE_APPOINTMENT';

export interface BookingDraft {
  serviceIds: number[];
  branchId: number | null;
  stylistId: number | null;
  date: string | null;
  time: string | null;
  customerName: string | null;
  phone: string | null;
  awaitingSlot?: 'service' | 'branch' | 'date' | 'time' | 'name' | 'phone' | 'reschedule_date' | 'reschedule_time' | null;
  targetAppointmentId?: number | null;
  helpStreak?: number;
}

export class ChatHistoryItemDto {
  @IsIn(['user', 'assistant'])
  role: 'user' | 'assistant';

  @IsString()
  @MaxLength(400)
  content: string;
}

export class BookingDraftDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsInt({ each: true })
  serviceIds?: number[];

  @IsOptional()
  @IsInt()
  branchId?: number | null;

  @IsOptional()
  @IsInt()
  stylistId?: number | null;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date?: string | null;

  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  time?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  customerName?: string | null;

  @IsOptional()
  @IsString()
  @Matches(PHONE_RE)
  phone?: string | null;

  @IsOptional()
  @IsIn(['service', 'branch', 'date', 'time', 'name', 'phone', 'reschedule_date', 'reschedule_time'])
  awaitingSlot?: BookingDraft['awaitingSlot'];

  @IsOptional()
  @IsInt()
  targetAppointmentId?: number | null;

  @IsOptional()
  @IsInt()
  helpStreak?: number;
}

export class CustomerAssistantQueryDto {
  @IsString()
  @IsNotEmpty({ message: 'Vui lòng nhập nội dung' })
  @MaxLength(500, { message: 'Tin nhắn tối đa 500 ký tự' })
  message: string;

  @IsOptional()
  @IsIn(['vi', 'en'])
  language?: ChatLanguage;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @ValidateNested({ each: true })
  @Type(() => ChatHistoryItemDto)
  history?: ChatHistoryItemDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => BookingDraftDto)
  draft?: BookingDraftDto | null;
}

export class CustomerAssistantConfirmDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  actionToken: string;

  @IsOptional()
  @IsIn(['vi', 'en'])
  language?: ChatLanguage;
}

export interface CustomerCardAction {
  label: string;
  prompt?: string;
  to?: string;
  tone?: 'primary' | 'ghost';
}

export interface CustomerCardRow {
  label: string;
  value: string;
  tone?: 'ok' | 'warn' | 'bad' | 'info' | 'muted';
  actions?: CustomerCardAction[];
}

export interface CustomerCard {
  title: string;
  subtitle?: string;
  rows: CustomerCardRow[];
}

export interface CustomerConfirmation {
  actionType: CustomerActionType;
  actionToken: string;
  expiresAt: string;
  title: string;
  fields: { label: string; value: string }[];
  warning?: string;
  confirmLabel: string;
}

export interface CustomerAssistantResponse {
  reply: string;
  mode: 'fast' | 'llm' | 'guard';
  elapsedMs: number;
  requiresLogin?: boolean;
  draft?: BookingDraft | null;
  cards?: CustomerCard[];
  confirmation?: CustomerConfirmation;
  links?: { label: string; to: string }[];
  suggestions?: string[];
  handoff?: { hotline: string | null; address: string | null; openTime: string; closeTime: string };
}

export type CustomerSseEvent =
  | { type: 'status'; phase: 'checking' | 'searching' | 'thinking' | 'drafting'; label: string }
  | { type: 'delta'; text: string }
  | { type: 'final'; data: CustomerAssistantResponse }
  | { type: 'error'; status: number; message: string };

export interface PublicServiceView {
  id: number;
  name: string;
  category: string;
  audience: string;
  basePrice: number;
  priceFrom: boolean;
  durationMinutes: number;
  description: string | null;
}

export interface PublicBranchView {
  id: number;
  name: string;
  address: string;
  phone: string | null;
  openTime: string;
  closeTime: string;
}

export interface PublicStylistView {
  id: number;
  fullName: string;
  level: string;
  bio: string | null;
  branchId: number | null;
  skills: { id: number; name: string; category: string }[];
}

export interface PublicClosedDayView {
  date: string;
  reason: string;
  branchId: number | null;
}
