import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { AppointmentsService } from '../../appointments/appointments.service';
import { BranchesService } from '../../branches/branches.module';
import { CatalogService } from '../../catalog/catalog.module';
import { AuthUser } from '../../common/auth.decorators';
import { BusinessRuleError } from '../../common/business.error';
import { BusinessRulesConfig } from '../../common/business-rules.config';
import { fmtVnd } from '../../common/format';
import { AppointmentStatus, Role } from '../../common/enums';
import { addMinutes, vnDateString, vnDateTime, vnTimeString } from '../../common/time';
import { CustomersService } from '../../customers/customers.module';
import { LoyaltyService } from '../../loyalty/loyalty.module';
import { isLlmConfigured } from '../assistant.llm';
import {
  createEmptyDraft,
  isValidVnDate,
  mergeBookingDraft,
  parseCustomerMessage,
  scoreServicesForConsultation,
} from './customer-assistant.engine';
import {
  CustomerAssistantLimiter,
  inspectUserMessage,
  scrubOutput,
} from './customer-assistant.guard';
import {
  classifyCustomerIntentWithLlm,
  generateCustomerReplyWithLlm,
  isSafePhone,
} from './customer-assistant.llm';
import { buildPublicContext, PublicSalonContext } from './customer-assistant.rag';
import { CustomerActionTokenService, isValidGuestSessionId } from './customer-assistant.token';
import { CustomerChatHistoryService } from './customer-chat-history.service';
import { DeskEvents } from '../../realtime/realtime.module';
import {
  BookingDraft,
  ChatLanguage,
  CustomerAssistantConfirmDto,
  CustomerAssistantQueryDto,
  CustomerAssistantResponse,
  CustomerCardRow,
  CustomerSseEvent,
} from './customer-assistant.types';

export interface QueryCallbacks {
  signal?: AbortSignal;
  onStatus?: (phase: 'checking' | 'searching' | 'thinking' | 'drafting', label: string) => void;
  onDelta?: (text: string) => void;
}

const APPT_STATUS_LABEL: Record<ChatLanguage, Record<string, string>> = {
  vi: {
    BOOKED: 'Đã đặt',
    CONFIRMED: 'Đã xác nhận',
    LATE: 'Đến trễ',
    CHECKED_IN: 'Đã check-in',
    IN_SERVICE: 'Đang phục vụ',
    COMPLETED: 'Hoàn tất',
    CANCELLED: 'Đã hủy',
    NO_SHOW: 'Vắng mặt',
  },
  en: {
    BOOKED: 'Booked',
    CONFIRMED: 'Confirmed',
    LATE: 'Late',
    CHECKED_IN: 'Checked in',
    IN_SERVICE: 'In service',
    COMPLETED: 'Completed',
    CANCELLED: 'Cancelled',
    NO_SHOW: 'No show',
  },
};

@Injectable()
export class CustomerAssistantService {
  private readonly logger = new Logger('CustomerAssistant');
  private readonly limiter: CustomerAssistantLimiter;
  private readonly tokens: CustomerActionTokenService;

  constructor(
    private readonly appointments: AppointmentsService,
    private readonly catalog: CatalogService,
    private readonly branches: BranchesService,
    private readonly loyalty: LoyaltyService,
    private readonly customers: CustomersService,
    private readonly rules: BusinessRulesConfig,
    @Optional() private readonly history?: CustomerChatHistoryService,
    @Optional() private readonly deskEvents?: DeskEvents,
    @Optional() limiter?: CustomerAssistantLimiter,
    @Optional() tokens?: CustomerActionTokenService,
  ) {
    this.limiter = limiter ?? new CustomerAssistantLimiter();
    this.tokens = tokens ?? new CustomerActionTokenService();
  }

  now(): Date {
    return new Date();
  }

  private rateLimitKey(user: AuthUser | null, ip: string): string {
    return user?.accountId ? `account:${user.accountId}` : `ip:${ip || 'unknown'}`;
  }

  private assertCustomerAccount(user: AuthUser | null): asserts user is AuthUser & { customerId: number } {
    if (!user || user.role !== Role.CUSTOMER || user.customerId == null) {
      throw new ForbiddenException('Vui lòng đăng nhập bằng tài khoản khách hàng để thực hiện thao tác này');
    }
  }

  async loadPublicContext(): Promise<PublicSalonContext> {
    const [info, services, branches, stylists, closedDays] = await Promise.all([
      Promise.resolve(this.catalog.salonInfo()),
      this.catalog.list(false, null),
      this.branches.list(false),
      this.catalog.publicStylists(),
      this.catalog.listClosedDays(true, null),
    ]);
    return buildPublicContext({
      info,
      services: services as Record<string, any>[],
      branches: branches as Record<string, any>[],
      stylists: stylists as Record<string, any>[],
      closedDays: closedDays as Record<string, any>[],
    });
  }

  quickActions(lang: ChatLanguage, loggedIn: boolean): { label: string; prompt: string }[] {
    if (lang === 'en') {
      return [
        { label: 'Service prices', prompt: 'What services and prices do you offer?' },
        { label: 'Book appointment', prompt: 'I want to book an appointment' },
        { label: 'Branches & hours', prompt: 'Branches and opening hours' },
        { label: 'Cancellation policy', prompt: 'Cancellation and reschedule policy' },
        ...(loggedIn ? [{ label: 'My appointments', prompt: 'Show my appointments' }] : []),
      ];
    }
    return [
      { label: 'Bảng giá dịch vụ', prompt: 'Xem bảng giá dịch vụ' },
      { label: 'Đặt lịch ngay', prompt: 'Tôi muốn đặt lịch' },
      { label: 'Chi nhánh & giờ mở cửa', prompt: 'Địa chỉ chi nhánh và giờ mở cửa' },
      { label: 'Chính sách hủy/đổi lịch', prompt: 'Chính sách hủy và đổi lịch' },
      ...(loggedIn ? [{ label: 'Lịch hẹn của tôi', prompt: 'Xem lịch hẹn của tôi' }] : []),
    ];
  }

  async meta(language: ChatLanguage = 'vi', user: AuthUser | null = null) {
    const ctx = await this.loadPublicContext();
    return {
      llmEnabled: isLlmConfigured(),
      quickActions: this.quickActions(language, user?.role === Role.CUSTOMER && user.customerId != null),
      salon: {
        name: ctx.info.name,
        hotline: ctx.info.hotline,
        address: ctx.info.address,
        openTime: ctx.info.openTime,
        closeTime: ctx.info.closeTime,
      },
      branches: ctx.branches,
    };
  }

  private hoursUntilStart(date: string, time: string, now = this.now()): number {
    return (vnDateTime(date, time).getTime() - now.getTime()) / 3_600_000;
  }

  private handoffData(ctx: PublicSalonContext) {
    return {
      hotline: ctx.info.hotline,
      address: ctx.info.address,
      openTime: ctx.info.openTime,
      closeTime: ctx.info.closeTime,
    };
  }

  private hotlineText(ctx: PublicSalonContext, lang: ChatLanguage): string {
    if (ctx.info.hotline) {
      return lang === 'en' ? `hotline ${ctx.info.hotline}` : `hotline ${ctx.info.hotline}`;
    }
    return lang === 'en' ? 'our reception desk' : 'quầy lễ tân chi nhánh';
  }

  async query(
    dto: CustomerAssistantQueryDto,
    user: AuthUser | null,
    meta: { ip: string; guestSessionId: string | null },
    callbacks: QueryCallbacks = {},
  ): Promise<CustomerAssistantResponse> {
    const started = Date.now();
    const lang: ChatLanguage = dto.language === 'en' ? 'en' : 'vi';
    const rlKey = this.rateLimitKey(user, meta.ip);

    // Combined rate limit dùng chung cho cả /stream và /query
    const reqCheck = this.limiter.consumeRequest(rlKey);
    if (!reqCheck.allowed) {
      throw new HttpException(
        lang === 'en'
          ? 'Too many messages. Please wait a moment and try again.'
          : 'Bạn nhắn hơi nhanh, vui lòng đợi ít giây rồi thử lại nhé.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    callbacks.onStatus?.('checking', lang === 'en' ? 'Checking your request...' : 'Đang kiểm tra yêu cầu...');

    const guard = inspectUserMessage(dto.message);
    if (!guard.ok) {
      if (guard.strike) {
        this.limiter.recordStrike(rlKey);
      }
      const reply =
        guard.reason === 'injection'
          ? lang === 'en'
            ? 'I can only help with Atelier salon services, pricing, policies, and bookings. How can I assist you with your hair appointment?'
            : 'Mình chỉ hỗ trợ tư vấn dịch vụ, bảng giá, chính sách và đặt lịch tại Atelier. Bạn đang quan tâm đến dịch vụ nào ạ?'
          : guard.reason === 'off_topic'
            ? lang === 'en'
              ? 'I specialize in Atelier Luxury Haircare services and bookings. Would you like to check our service menu or available time slots?'
              : 'Mình là trợ lý của salon tóc Atelier nên chỉ hỗ trợ về dịch vụ tóc, bảng giá, chính sách và đặt lịch. Bạn muốn xem dịch vụ hay khung giờ trống ạ?'
            : lang === 'en'
              ? 'Please enter a message so I can help you.'
              : 'Bạn hãy nhập nội dung cần hỗ trợ nhé.';

      return {
        reply,
        mode: 'guard',
        elapsedMs: Date.now() - started,
        suggestions: this.quickActions(lang, user?.role === Role.CUSTOMER).slice(0, 3).map((q) => q.prompt),
      };
    }

    const sanitizedMessage = guard.sanitized;
    const today = vnDateString(this.now());
    callbacks.onStatus?.('searching', lang === 'en' ? 'Looking up salon information...' : 'Đang tra cứu thông tin salon...');
    const ctx = await this.loadPublicContext();

    const validServiceIds = new Set(ctx.services.map((s) => s.id));
    const validBranchIds = new Set(ctx.branches.map((b) => b.id));
    const validStylistIds = new Set(ctx.stylists.map((s) => s.id));

    const currentDraft: BookingDraft | null = dto.draft
      ? mergeBookingDraft(
          dto.draft as BookingDraft,
          {},
          validServiceIds,
          validBranchIds,
          validStylistIds,
        )
      : null;

    let parsed = parseCustomerMessage(sanitizedMessage, today, ctx.services, ctx.branches, ctx.stylists, currentDraft);
    let mode: 'fast' | 'llm' = 'fast';

    const finish = (
      res: Omit<CustomerAssistantResponse, 'elapsedMs' | 'mode'>,
      overrideMode?: 'fast' | 'llm' | 'guard',
    ): CustomerAssistantResponse => {
      const reply = scrubOutput(res.reply);
      const finalMode = overrideMode ?? mode;
      if (
        this.history &&
        user?.role === Role.CUSTOMER &&
        user.customerId != null &&
        !callbacks.signal?.aborted &&
        parsed.intent !== 'RESET_DRAFT'
      ) {
        void this.history.recordTurn({
          customerId: user.customerId,
          accountId: user.accountId,
          language: lang,
          userMessage: sanitizedMessage,
          assistantReply: reply,
          mode: finalMode,
          links: res.links,
          cards: res.cards,
        });
      }
      return {
        ...res,
        reply,
        mode: finalMode,
        elapsedMs: Date.now() - started,
      };
    };

    // Chuyển nhân viên / reset / chào hỏi
    if (parsed.intent === 'RESET_DRAFT') {
      return finish({
        reply:
          lang === 'en'
            ? 'Your draft booking has been cleared. What would you like to do next?'
            : 'Mình đã xóa thông tin đang nhập. Bạn muốn tư vấn hay đặt lịch lại từ đầu ạ?',
        draft: null,
        suggestions: this.quickActions(lang, user?.role === Role.CUSTOMER).slice(0, 3).map((q) => q.prompt),
      });
    }

    if (parsed.intent === 'HUMAN_HANDOFF') {
      const h = this.handoffData(ctx);
      void this.deskEvents?.publishHandoff(currentDraft?.branchId ?? null, user?.role === Role.CUSTOMER);
      return finish({
        reply:
          lang === 'en'
            ? `You can reach our team directly via ${this.hotlineText(ctx, lang)} (${h.openTime}–${h.closeTime}). We have notified reception to stand by.`
            : `Bạn có thể liên hệ trực tiếp ${this.hotlineText(ctx, lang)} (${h.openTime}–${h.closeTime}) để gặp lễ tân hỗ trợ ngay ạ.`,
        handoff: h,
        draft: null,
        links: [{ label: lang === 'en' ? 'Booking page' : 'Trang đặt lịch', to: '/dat-lich' }],
      });
    }

    if (parsed.intent === 'GREETING') {
      const namePart = user?.role === Role.CUSTOMER && user.name ? ` ${user.name}` : '';
      return finish({
        reply:
          lang === 'en'
            ? `Hello${namePart}! Welcome to ${ctx.info.name}. I can help you check prices, recommend services, view open slots, or book an appointment.`
            : `Xin chào${namePart}! Chào mừng bạn đến với ${ctx.info.name}. Mình có thể hỗ trợ xem bảng giá, tư vấn dịch vụ, kiểm tra giờ trống và đặt lịch giúp bạn.`,
        suggestions: this.quickActions(lang, user?.role === Role.CUSTOMER).slice(0, 4).map((q) => q.prompt),
      });
    }

    // Nếu bộ rule chưa chắc chắn & LLM khả dụng & chưa bị khóa strike -> phân loại ý định qua LLM
    if (parsed.intent === 'HELP' && isLlmConfigured() && !this.limiter.isLlmLocked(rlKey)) {
      const llmQuota = this.limiter.consumeLlm(rlKey);
      if (llmQuota.allowed) {
        callbacks.onStatus?.('thinking', lang === 'en' ? 'Understanding your question...' : 'Đang phân tích câu hỏi...');
        const classified = await classifyCustomerIntentWithLlm({
          message: sanitizedMessage,
          history: dto.history,
          todayVn: today,
          ctx,
          signal: callbacks.signal,
        });
        if (classified && classified.intent !== 'HELP') {
          parsed = {
            intent: classified.intent,
            confidence: 0.85,
            entities: {
              ...parsed.entities,
              serviceIds: classified.serviceIds.length ? classified.serviceIds : parsed.entities.serviceIds,
              branchId: classified.branchId ?? parsed.entities.branchId,
              stylistId: classified.stylistId ?? parsed.entities.stylistId,
              date: classified.date ?? parsed.entities.date,
              time: classified.time ?? parsed.entities.time,
            },
          };
          mode = 'llm';
        } else {
          // Trả lời mở grounded 100% qua LLM streaming
          callbacks.onStatus?.('drafting', lang === 'en' ? 'Drafting a reply...' : 'Đang soạn câu trả lời...');
          const llmReply = await generateCustomerReplyWithLlm({
            message: sanitizedMessage,
            history: dto.history,
            language: lang,
            ctx,
            signal: callbacks.signal,
            onDelta: callbacks.onDelta,
          });
          if (llmReply) {
            return finish(
              {
                reply: llmReply,
                suggestions: this.quickActions(lang, user?.role === Role.CUSTOMER).slice(0, 3).map((q) => q.prompt),
              },
              'llm',
            );
          }
        }
      }
    }

    const { intent, entities } = parsed;

    // --- THÔNG TIN DỊCH VỤ & GIÁ ---
    if (intent === 'SERVICE_INFO') {
      const matched = entities.serviceIds.length
        ? ctx.services.filter((s) => entities.serviceIds.includes(s.id))
        : ctx.services.slice(0, 8);
      const rows: CustomerCardRow[] = matched.map((s) => ({
        label: s.name,
        value: `${s.priceFrom ? (lang === 'en' ? 'From ' : 'Từ ') : ''}${fmtVnd(s.basePrice)} · ${s.durationMinutes} ${lang === 'en' ? 'min' : 'phút'}`,
        tone: 'info',
        actions: [
          {
            label: lang === 'en' ? 'Book' : 'Đặt lịch',
            prompt: lang === 'en' ? `Book ${s.name}` : `Đặt lịch ${s.name}`,
          },
        ],
      }));
      return finish({
        reply: matched.length
          ? lang === 'en'
            ? `Here are ${matched.length} active service(s) from our menu:`
            : `Dưới đây là ${matched.length} dịch vụ đang áp dụng tại ${ctx.info.name}:`
          : lang === 'en'
            ? 'No matching active services were found.'
            : 'Hiện chưa tìm thấy dịch vụ phù hợp.',
        cards: matched.length
          ? [
              {
                title: lang === 'en' ? 'Active Services' : 'Bảng giá dịch vụ',
                subtitle:
                  ctx.services.length > matched.length && !entities.serviceIds.length
                    ? lang === 'en'
                      ? `Showing ${matched.length}/${ctx.services.length} services`
                      : `Hiển thị ${matched.length}/${ctx.services.length} dịch vụ`
                    : undefined,
                rows,
              },
            ]
          : undefined,
        links: [{ label: lang === 'en' ? 'Full booking page' : 'Xem toàn bộ & đặt lịch', to: '/dat-lich' }],
      });
    }

    // --- CHI NHÁNH, GIỜ MỞ CỬA, NGÀY NGHỈ ---
    if (intent === 'BRANCH_INFO') {
      const rows: CustomerCardRow[] = ctx.branches.map((b) => ({
        label: b.name,
        value: `${b.address}${b.phone ? ` · ${b.phone}` : ''} (${b.openTime}–${b.closeTime})`,
        tone: 'ok',
      }));
      const closedCard = ctx.closedDays.length
        ? {
            title: lang === 'en' ? 'Upcoming Closed Days' : 'Ngày nghỉ sắp tới',
            rows: ctx.closedDays.slice(0, 5).map((d) => ({
              label: d.date,
              value: d.reason,
              tone: 'warn' as const,
            })),
          }
        : null;
      return finish({
        reply:
          lang === 'en'
            ? `${ctx.info.name} currently operates ${ctx.branches.length} branch(es) (${ctx.info.openTime}–${ctx.info.closeTime}).${ctx.info.hotline ? ` Hotline: ${ctx.info.hotline}.` : ''}`
            : `${ctx.info.name} hiện có ${ctx.branches.length} chi nhánh, mở cửa ${ctx.info.openTime}–${ctx.info.closeTime}.${ctx.info.hotline ? ` Hotline: ${ctx.info.hotline}.` : ''}`,
        cards: [
          { title: lang === 'en' ? 'Branches' : 'Hệ thống chi nhánh', rows },
          ...(closedCard ? [closedCard] : []),
        ],
        links: [{ label: lang === 'en' ? 'Book now' : 'Đặt lịch ngay', to: '/dat-lich' }],
      });
    }

    // --- CHÍNH SÁCH ---
    if (intent === 'POLICY_INFO') {
      const i = ctx.info;
      const lp = ctx.loyaltyPolicy;
      return finish({
        reply:
          lang === 'en'
            ? `Cancellation/rescheduling must be made at least ${i.cancelLockHours} hour(s) in advance. Late arrival grace period is ${i.graceMinutes} minutes.`
            : `Khách cần hủy/đổi lịch trước ít nhất ${i.cancelLockHours} giờ. Thời gian ân hạn khi đến trễ là ${i.graceMinutes} phút.`,
        cards: [
          {
            title: lang === 'en' ? 'Salon Policies' : 'Chính sách & Quy định',
            rows: [
              {
                label: lang === 'en' ? 'Cancel / Reschedule' : 'Hủy / Đổi lịch',
                value:
                  lang === 'en'
                    ? `At least ${i.cancelLockHours}h before appointment`
                    : `Báo trước tối thiểu ${i.cancelLockHours} giờ`,
                tone: 'info',
              },
              {
                label: lang === 'en' ? 'Late Arrival / Grace' : 'Đến trễ / Ân hạn',
                value:
                  lang === 'en'
                    ? `${i.graceMinutes} minutes grace period`
                    : `Ân hạn tối đa ${i.graceMinutes} phút`,
              },
              {
                label: lang === 'en' ? 'Early Check-in' : 'Check-in sớm',
                value:
                  lang === 'en'
                    ? `Up to ${i.checkInEarlyMinutes} minutes before`
                    : `Tối đa ${i.checkInEarlyMinutes} phút trước giờ hẹn`,
              },
              {
                label: lang === 'en' ? 'Loyalty Points' : 'Tích điểm thành viên',
                value:
                  lang === 'en'
                    ? `1 pt / ${fmtVnd(lp.vndPerPointEarned)} · 1 pt = ${fmtVnd(lp.vndPerPointRedeemed)}`
                    : `1 điểm / ${fmtVnd(lp.vndPerPointEarned)} · 1 điểm = ${fmtVnd(lp.vndPerPointRedeemed)}`,
                tone: 'ok',
              },
            ],
          },
        ],
        links: [{ label: lang === 'en' ? 'Full policy page' : 'Xem trang Chính sách', to: '/chinh-sach' }],
      });
    }

    // --- STYLIST ---
    if (intent === 'STYLIST_INFO') {
      const shown = ctx.stylists.slice(0, 8);
      return finish({
        reply: shown.length
          ? lang === 'en'
            ? `Here are ${shown.length} featured stylist(s) at ${ctx.info.name}:`
            : `Đây là ${shown.length} stylist nổi bật tại ${ctx.info.name}:`
          : lang === 'en'
            ? 'No public stylist profiles are available right now.'
            : 'Hiện chưa có hồ sơ stylist công khai.',
        cards: shown.length
          ? [
              {
                title: lang === 'en' ? 'Stylist Team' : 'Đội ngũ Stylist',
                rows: shown.map((st) => ({
                  label: `${st.fullName} · ${st.level}`,
                  value: st.skills.map((k) => k.name).join(', ') || (lang === 'en' ? 'All hair services' : 'Đa dạng dịch vụ'),
                  tone: 'info',
                })),
              },
            ]
          : undefined,
        links: [{ label: lang === 'en' ? 'Choose stylist & book' : 'Chọn stylist & đặt lịch', to: '/dat-lich' }],
      });
    }

    // --- TƯ VẤN DỊCH VỤ ---
    if (intent === 'CONSULT') {
      const recommended = scoreServicesForConsultation(
        ctx.services,
        entities.hairGoal,
        entities.budget,
        entities.audienceHint,
      );
      let llmText: string | null = null;
      if (isLlmConfigured() && !this.limiter.isLlmLocked(rlKey)) {
        const llmQuota = this.limiter.consumeLlm(rlKey);
        if (llmQuota.allowed) {
          callbacks.onStatus?.('drafting', lang === 'en' ? 'Preparing personalized advice...' : 'Đang tư vấn dịch vụ phù hợp...');
          llmText = await generateCustomerReplyWithLlm({
            message: sanitizedMessage,
            history: dto.history,
            language: lang,
            ctx,
            signal: callbacks.signal,
            onDelta: callbacks.onDelta,
          });
        }
      }
      const fallbackReply =
        lang === 'en'
          ? `Based on your needs${entities.budget ? ` (budget ~${fmtVnd(entities.budget)})` : ''}, here are my top recommendations:`
          : `Dựa theo nhu cầu của bạn${entities.budget ? ` (ngân sách khoảng ${fmtVnd(entities.budget)})` : ''}, mình gợi ý các dịch vụ phù hợp nhất:`;

      return finish(
        {
          reply: llmText || fallbackReply,
          cards: recommended.length
            ? [
                {
                  title: lang === 'en' ? 'Recommended Services' : 'Gợi ý dịch vụ phù hợp',
                  rows: recommended.map((s) => ({
                    label: s.name,
                    value: `${s.priceFrom ? (lang === 'en' ? 'From ' : 'Từ ') : ''}${fmtVnd(s.basePrice)} · ${s.durationMinutes} ${lang === 'en' ? 'min' : 'phút'}`,
                    tone: 'ok',
                    actions: [
                      {
                        label: lang === 'en' ? 'Book this' : 'Đặt dịch vụ này',
                        prompt: lang === 'en' ? `Book ${s.name}` : `Đặt lịch ${s.name}`,
                      },
                    ],
                  })),
                },
              ]
            : undefined,
        },
        llmText ? 'llm' : 'fast',
      );
    }

    // --- KIỂM TRA KHUNG GIỜ TRỐNG ---
    if (intent === 'CHECK_AVAILABILITY') {
      const date = entities.date ?? currentDraft?.date ?? today;
      const serviceIds = entities.serviceIds.length ? entities.serviceIds : currentDraft?.serviceIds ?? [];
      const branchId = entities.branchId ?? currentDraft?.branchId ?? ctx.branches[0]?.id ?? null;

      if (!serviceIds.length) {
        return finish({
          reply:
            lang === 'en'
              ? 'Which service would you like to check availability for?'
              : 'Bạn muốn kiểm tra giờ trống cho dịch vụ nào ạ?',
          suggestions: ctx.services.slice(0, 3).map((s) => (lang === 'en' ? `Availability for ${s.name}` : `Giờ trống ${s.name}`)),
        });
      }
      if (!isValidVnDate(date)) {
        return finish({
          reply: lang === 'en' ? 'That date does not look valid. Please enter DD/MM or YYYY-MM-DD.' : 'Ngày này chưa hợp lệ. Bạn nhập lại dạng DD/MM hoặc YYYY-MM-DD nhé.',
        });
      }

      try {
        const avail = await this.appointments.availability({
          date,
          serviceIds,
          stylistId: entities.stylistId ?? currentDraft?.stylistId ?? null,
          branchId,
        });
        const free = avail.slots.filter((s) => s.available);
        const top = free.slice(0, 6);
        return finish({
          reply: top.length
            ? lang === 'en'
              ? `${free.length} open slot(s) found on ${date} at ${avail.branch.name}:`
              : `Ngày ${date} tại ${avail.branch.name} còn ${free.length} khung giờ trống:`
            : lang === 'en'
              ? `No available slots left on ${date} at ${avail.branch.name}. Please try another day.`
              : `Ngày ${date} tại ${avail.branch.name} đã hết giờ trống. Bạn thử chọn ngày khác nhé.`,
          cards: top.length
            ? [
                {
                  title: `${avail.branch.name} · ${date}`,
                  rows: top.map((s) => ({
                    label: s.time,
                    value: lang === 'en' ? 'Available' : 'Còn trống',
                    tone: 'ok',
                    actions: [
                      {
                        label: lang === 'en' ? 'Pick' : 'Chọn giờ',
                        prompt: lang === 'en' ? `Book at ${s.time} on ${date}` : `Đặt lịch lúc ${s.time} ngày ${date}`,
                      },
                    ],
                  })),
                },
              ]
            : undefined,
          draft: mergeBookingDraft(currentDraft, { serviceIds, branchId, date }, validServiceIds, validBranchIds, validStylistIds),
        });
      } catch (err) {
        return finish({
          reply:
            err instanceof BusinessRuleError
              ? err.message
              : lang === 'en'
                ? 'Could not check availability right now.'
                : 'Chưa thể kiểm tra giờ trống lúc này, bạn vui lòng thử lại sau.',
        });
      }
    }

    // --- XEM LỊCH CÁ NHÂN (CHỈ CUSTOMER ĐÃ ĐĂNG NHẬP) ---
    if (intent === 'MY_APPOINTMENTS') {
      if (user?.role !== Role.CUSTOMER || user.customerId == null) {
        return finish({
          requiresLogin: true,
          reply:
            lang === 'en'
              ? 'Please sign in to view your personal appointments. For privacy, guests cannot look up bookings by phone number.'
              : 'Bạn vui lòng đăng nhập để xem lịch hẹn của mình. Để bảo mật thông tin, khách chưa đăng nhập không thể tra cứu lịch qua số điện thoại.',
          links: [{ label: lang === 'en' ? 'Sign in' : 'Đăng nhập', to: '/dang-nhap' }],
        });
      }
      const list = await this.appointments.listForCustomer(user.customerId);
      const upcoming = list.filter((a) =>
        [AppointmentStatus.BOOKED, AppointmentStatus.CONFIRMED, AppointmentStatus.LATE, AppointmentStatus.CHECKED_IN, AppointmentStatus.IN_SERVICE].includes(a.status),
      );
      const shown = (upcoming.length ? upcoming : list).slice(0, 5);
      return finish({
        reply: shown.length
          ? lang === 'en'
            ? `You have ${upcoming.length} upcoming appointment(s):`
            : `Bạn hiện có ${upcoming.length} lịch hẹn sắp tới:`
          : lang === 'en'
            ? 'You have no appointments yet.'
            : 'Bạn chưa có lịch hẹn nào.',
        cards: shown.length
          ? [
              {
                title: lang === 'en' ? 'My Appointments' : 'Lịch hẹn của tôi',
                rows: shown.map((a) => {
                  const dt = `${vnDateString(a.startAt)} ${vnTimeString(a.startAt)}`;
                  const canEdit = [AppointmentStatus.BOOKED, AppointmentStatus.CONFIRMED, AppointmentStatus.LATE].includes(a.status);
                  return {
                    label: `${a.code} · ${dt}`,
                    value: `${APPT_STATUS_LABEL[lang][a.status] ?? a.status} · ${a.items.map((i) => i.service.name).join(', ')}`,
                    tone: a.status === AppointmentStatus.CONFIRMED ? 'ok' : a.status === AppointmentStatus.LATE ? 'bad' : 'info',
                    actions: canEdit
                      ? [
                          { label: lang === 'en' ? 'Reschedule' : 'Đổi giờ', prompt: lang === 'en' ? `Reschedule #${a.id}` : `Đổi lịch #${a.id}` },
                          { label: lang === 'en' ? 'Cancel' : 'Hủy lịch', tone: 'ghost', prompt: lang === 'en' ? `Cancel #${a.id}` : `Hủy lịch #${a.id}` },
                        ]
                      : undefined,
                  };
                }),
              },
            ]
          : undefined,
        links: [{ label: lang === 'en' ? 'Open My Account' : 'Quản lý tại Tài khoản', to: '/tai-khoan#lich-hen' }],
      });
    }

    // --- XEM HẠNG THÀNH VIÊN & ĐIỂM LOYALTY ---
    if (intent === 'MY_LOYALTY') {
      if (user?.role !== Role.CUSTOMER || user.customerId == null) {
        return finish({
          requiresLogin: true,
          reply:
            lang === 'en'
              ? 'Please sign in to check your loyalty points and membership tier.'
              : 'Bạn vui lòng đăng nhập để xem điểm tích lũy và hạng thành viên của mình.',
          links: [{ label: lang === 'en' ? 'Sign in' : 'Đăng nhập', to: '/dang-nhap' }],
        });
      }
      const l = await this.loyalty.ofCustomer(user.customerId);
      return finish({
        reply:
          lang === 'en'
            ? `You are at ${l.tierLabel} tier with ${l.points.toLocaleString('en-US')} loyalty points (total spend: ${fmtVnd(l.totalSpend)}).`
            : `Bạn đang ở hạng ${l.tierLabel} với ${l.points.toLocaleString('vi-VN')} điểm tích lũy (tổng chi tiêu ${fmtVnd(l.totalSpend)}).`,
        cards: [
          {
            title: lang === 'en' ? 'Membership & Loyalty' : 'Hạng thành viên & Điểm thưởng',
            rows: [
              { label: lang === 'en' ? 'Tier' : 'Hạng hiện tại', value: l.tierLabel, tone: 'ok' },
              { label: lang === 'en' ? 'Points' : 'Điểm hiện có', value: `${l.points.toLocaleString('vi-VN')}`, tone: 'info' },
              { label: lang === 'en' ? 'Total Spend' : 'Tổng chi tiêu', value: fmtVnd(l.totalSpend) },
              ...(l.nextTier
                ? [
                    {
                      label: lang === 'en' ? 'Next Tier' : 'Hạng tiếp theo',
                      value:
                        lang === 'en'
                          ? `${l.nextTier.label} (${fmtVnd(l.nextTier.missing)} away)`
                          : `${l.nextTier.label} (còn thiếu ${fmtVnd(l.nextTier.missing)})`,
                      tone: 'muted' as const,
                    },
                  ]
                : []),
            ],
          },
        ],
        links: [{ label: lang === 'en' ? 'View account' : 'Xem tài khoản', to: '/tai-khoan' }],
      });
    }

    // --- HỦY LỊCH (HITL) ---
    if (intent === 'CANCEL_APPOINTMENT') {
      if (user?.role !== Role.CUSTOMER || user.customerId == null) {
        return finish({
          requiresLogin: true,
          reply:
            lang === 'en'
              ? 'Please sign in to cancel an appointment. Guests cannot cancel by phone number.'
              : 'Bạn vui lòng đăng nhập để hủy lịch hẹn. Khách chưa đăng nhập không thể hủy lịch bằng số điện thoại.',
          links: [{ label: lang === 'en' ? 'Sign in' : 'Đăng nhập', to: '/dang-nhap' }],
        });
      }
      const idMatch = sanitizedMessage.match(/#(\d+)/);
      const all = await this.appointments.listForCustomer(user.customerId);
      const editable = all.filter((a) =>
        [AppointmentStatus.BOOKED, AppointmentStatus.CONFIRMED, AppointmentStatus.LATE].includes(a.status),
      );
      if (!editable.length) {
        return finish({
          reply: lang === 'en' ? 'You have no cancellable appointments.' : 'Bạn không có lịch hẹn nào đang mở để hủy.',
        });
      }
      const target = idMatch ? editable.find((a) => a.id === Number(idMatch[1])) : editable.length === 1 ? editable[0] : null;
      if (!target) {
        return finish({
          reply: lang === 'en' ? 'Please choose which appointment you want to cancel:' : 'Bạn chọn lịch hẹn cần hủy bên dưới nhé:',
          cards: [
            {
              title: lang === 'en' ? 'Select appointment' : 'Chọn lịch cần hủy',
              rows: editable.slice(0, 5).map((a) => ({
                label: `${a.code} · ${vnDateString(a.startAt)} ${vnTimeString(a.startAt)}`,
                value: a.items.map((i) => i.service.name).join(', '),
                actions: [{ label: lang === 'en' ? 'Cancel' : 'Chọn hủy', tone: 'ghost', prompt: `Hủy lịch #${a.id}` }],
              })),
            },
          ],
        });
      }
      if (target.hoursUntilStart(this.now()) < this.rules.cancelLockHours) {
        return finish({
          reply:
            lang === 'en'
              ? `Appointment ${target.code} is less than ${this.rules.cancelLockHours} hour(s) away, so online cancellation is locked. Please call ${this.hotlineText(ctx, lang)}.`
              : `Lịch ${target.code} còn dưới ${this.rules.cancelLockHours} giờ đến giờ hẹn nên không thể tự hủy online. Bạn vui lòng gọi ${this.hotlineText(ctx, lang)} để lễ tân hỗ trợ.`,
          handoff: this.handoffData(ctx),
        });
      }
      const signed = this.tokens.sign({
        typ: 'CANCEL_APPOINTMENT',
        accountId: user.accountId,
        guestSessionId: null,
        data: { appointmentId: target.id, customerId: user.customerId },
      });
      return finish({
        reply:
          lang === 'en'
            ? `Please confirm cancelling appointment ${target.code} below.`
            : `Vui lòng kiểm tra và xác nhận hủy lịch ${target.code} bên dưới.`,
        confirmation: {
          actionType: 'CANCEL_APPOINTMENT',
          actionToken: signed.token,
          expiresAt: signed.expiresAt,
          title: lang === 'en' ? `Cancel appointment · ${target.code}` : `Xác nhận hủy lịch · ${target.code}`,
          fields: [
            { label: lang === 'en' ? 'Time' : 'Thời gian', value: `${vnDateString(target.startAt)} · ${vnTimeString(target.startAt)}` },
            { label: lang === 'en' ? 'Services' : 'Dịch vụ', value: target.items.map((i) => i.service.name).join(', ') },
          ],
          warning:
            lang === 'en'
              ? 'This action cancels your booking immediately.'
              : 'Lịch hẹn sẽ được hủy ngay sau khi bạn xác nhận.',
          confirmLabel: lang === 'en' ? 'Confirm cancel' : 'Xác nhận hủy lịch',
        },
      });
    }

    // --- ĐỔI LỊCH (HITL + lastMinute warning) ---
    if (intent === 'RESCHEDULE_APPOINTMENT') {
      if (user?.role !== Role.CUSTOMER || user.customerId == null) {
        return finish({
          requiresLogin: true,
          reply:
            lang === 'en'
              ? 'Please sign in to reschedule an appointment.'
              : 'Bạn vui lòng đăng nhập để đổi lịch hẹn.',
          links: [{ label: lang === 'en' ? 'Sign in' : 'Đăng nhập', to: '/dang-nhap' }],
        });
      }
      const idMatch = sanitizedMessage.match(/#(\d+)/);
      const all = await this.appointments.listForCustomer(user.customerId);
      const editable = all.filter((a) =>
        [AppointmentStatus.BOOKED, AppointmentStatus.CONFIRMED, AppointmentStatus.LATE].includes(a.status),
      );
      if (!editable.length) {
        return finish({
          reply: lang === 'en' ? 'You have no appointments available to reschedule.' : 'Bạn không có lịch hẹn nào đang mở để đổi giờ.',
        });
      }
      const targetId = idMatch ? Number(idMatch[1]) : currentDraft?.targetAppointmentId ?? (editable.length === 1 ? editable[0].id : null);
      const target = targetId ? editable.find((a) => a.id === targetId) : null;
      if (!target) {
        return finish({
          reply: lang === 'en' ? 'Which appointment would you like to reschedule?' : 'Bạn chọn lịch hẹn cần đổi giờ bên dưới nhé:',
          cards: [
            {
              title: lang === 'en' ? 'Select appointment' : 'Chọn lịch cần đổi',
              rows: editable.slice(0, 5).map((a) => ({
                label: `${a.code} · ${vnDateString(a.startAt)} ${vnTimeString(a.startAt)}`,
                value: a.items.map((i) => i.service.name).join(', '),
                actions: [{ label: lang === 'en' ? 'Reschedule' : 'Chọn đổi', prompt: `Đổi lịch #${a.id}` }],
              })),
            },
          ],
        });
      }
      if (target.hoursUntilStart(this.now()) < this.rules.cancelLockHours) {
        return finish({
          reply:
            lang === 'en'
              ? `Appointment ${target.code} is less than ${this.rules.cancelLockHours} hour(s) away. Please call ${this.hotlineText(ctx, lang)}.`
              : `Lịch ${target.code} còn dưới ${this.rules.cancelLockHours} giờ nên không thể tự đổi online. Vui lòng gọi ${this.hotlineText(ctx, lang)}.`,
          handoff: this.handoffData(ctx),
        });
      }

      const newDate = entities.date ?? currentDraft?.date ?? null;
      const newTime = entities.time ?? currentDraft?.time ?? null;
      if (!newDate) {
        return finish({
          reply:
            lang === 'en'
              ? `Which new date would you like for appointment ${target.code}? (e.g. tomorrow or 28/12)`
              : `Bạn muốn đổi lịch ${target.code} sang ngày nào ạ? (vd: ngày mai hoặc 28/12)`,
          draft: { ...createEmptyDraft(), targetAppointmentId: target.id, awaitingSlot: 'reschedule_date' },
          suggestions: [
            lang === 'en' ? 'Tomorrow' : 'Ngày mai',
            addDaysQuick(today, 2),
          ],
        });
      }
      if (!newTime) {
        return finish({
          reply:
            lang === 'en'
              ? `What time on ${newDate} would you like for ${target.code}?`
              : `Bạn muốn đổi ${target.code} sang mấy giờ ngày ${newDate} ạ?`,
          draft: { ...createEmptyDraft(), targetAppointmentId: target.id, date: newDate, awaitingSlot: 'reschedule_time' },
          suggestions: ['10:00', '14:00', '16:30'],
        });
      }

      const avail = await this.appointments.availability(
        {
          date: newDate,
          serviceIds: target.items.map((i) => i.service.id),
          stylistId: entities.stylistId ?? null,
          branchId: target.branch?.id ?? null,
        },
        target.id,
      );
      const slot = avail.slots.find((s) => s.time === newTime);
      if (!slot || !slot.available) {
        const free = avail.slots.filter((s) => s.available).slice(0, 4).map((s) => s.time);
        return finish({
          reply:
            lang === 'en'
              ? `${newTime} on ${newDate} is unavailable.${free.length ? ` Nearby free slots: ${free.join(', ')}.` : ''}`
              : `Khung ${newTime} ngày ${newDate} không trống.${free.length ? ` Giờ trống gợi ý: ${free.join(', ')}.` : ''}`,
          draft: { ...createEmptyDraft(), targetAppointmentId: target.id, date: newDate, awaitingSlot: 'reschedule_time' },
          suggestions: free,
        });
      }

      const lastMinute = this.hoursUntilStart(newDate, newTime) < this.rules.cancelLockHours;
      const signed = this.tokens.sign({
        typ: 'RESCHEDULE_APPOINTMENT',
        accountId: user.accountId,
        guestSessionId: null,
        data: {
          appointmentId: target.id,
          customerId: user.customerId,
          date: newDate,
          time: newTime,
          stylistId: entities.stylistId ?? null,
        },
      });
      return finish({
        reply:
          lang === 'en'
            ? `Slot ${newTime} on ${newDate} is open! Please confirm rescheduling ${target.code} below.`
            : `Khung ${newTime} ngày ${newDate} còn trống! Vui lòng xác nhận đổi lịch ${target.code} bên dưới.`,
        draft: null,
        confirmation: {
          actionType: 'RESCHEDULE_APPOINTMENT',
          actionToken: signed.token,
          expiresAt: signed.expiresAt,
          title: lang === 'en' ? `Reschedule · ${target.code}` : `Xác nhận đổi lịch · ${target.code}`,
          fields: [
            { label: lang === 'en' ? 'Current' : 'Lịch cũ', value: `${vnDateString(target.startAt)} · ${vnTimeString(target.startAt)}` },
            { label: lang === 'en' ? 'New time' : 'Lịch mới', value: `${newDate} · ${newTime}` },
            { label: lang === 'en' ? 'Branch' : 'Chi nhánh', value: avail.branch.name },
          ],
          warning: lastMinute
            ? lang === 'en'
              ? `Note: this new time is less than ${this.rules.cancelLockHours} hour(s) away. Online modification will be locked afterward.`
              : `Lưu ý: giờ mới cách hiện tại dưới ${this.rules.cancelLockHours} giờ. Sau khi đổi sẽ không thể tự hủy/đổi online.`
            : undefined,
          confirmLabel: lang === 'en' ? 'Confirm reschedule' : 'Xác nhận đổi lịch',
        },
      });
    }

    // --- ĐẶT LỊCH MỚI (MULTI-TURN SLOT FILLING + HITL) ---
    if (intent === 'BOOK_APPOINTMENT') {
      let draft = mergeBookingDraft(currentDraft, entities, validServiceIds, validBranchIds, validStylistIds);

      // Prefill nhẹ bằng CustomersService.get() nếu đã đăng nhập CUSTOMER
      if (user?.role === Role.CUSTOMER && user.customerId != null && (!draft.customerName || !draft.phone)) {
        try {
          const profile = await this.customers.get(user.customerId);
          if (!draft.customerName) draft.customerName = profile.fullName;
          if (!draft.phone && isSafePhone(profile.phone)) draft.phone = profile.phone;
        } catch {
          /* bỏ qua nếu lỗi đọc profile */
        }
      }

      if (!draft.serviceIds.length) {
        draft = { ...draft, awaitingSlot: 'service' };
        return finish({
          reply: lang === 'en' ? 'Which service would you like to book?' : 'Bạn muốn đặt dịch vụ nào ạ?',
          draft,
          suggestions: ctx.services.slice(0, 4).map((s) => s.name),
        });
      }
      if (!draft.branchId && ctx.branches.length > 1) {
        draft = { ...draft, awaitingSlot: 'branch' };
        return finish({
          reply: lang === 'en' ? 'Which branch would you prefer?' : 'Bạn muốn đặt ở chi nhánh nào ạ?',
          draft,
          suggestions: ctx.branches.map((b) => b.name),
        });
      }
      if (!draft.branchId && ctx.branches.length === 1) {
        draft.branchId = ctx.branches[0].id;
      }
      if (!draft.date) {
        draft = { ...draft, awaitingSlot: 'date' };
        return finish({
          reply: lang === 'en' ? 'Which date works best for you? (e.g. today, tomorrow, 28/12)' : 'Bạn muốn đặt vào ngày nào ạ? (vd: hôm nay, ngày mai, 28/12)',
          draft,
          suggestions: [lang === 'en' ? 'Today' : 'Hôm nay', lang === 'en' ? 'Tomorrow' : 'Ngày mai'],
        });
      }
      if (!draft.time) {
        const selectedDate = draft.date;
        draft = { ...draft, awaitingSlot: 'time' };
        let freeHints: string[] = [];
        try {
          const avail = await this.appointments.availability({
            date: selectedDate,
            serviceIds: draft.serviceIds,
            stylistId: draft.stylistId,
            branchId: draft.branchId,
          });
          freeHints = avail.slots.filter((s) => s.available).slice(0, 4).map((s) => s.time);
        } catch {
          /* bỏ qua */
        }
        return finish({
          reply:
            lang === 'en'
              ? `What time on ${selectedDate} would you like?${freeHints.length ? ` Open slots include: ${freeHints.join(', ')}.` : ''}`
              : `Bạn muốn đặt mấy giờ ngày ${selectedDate} ạ?${freeHints.length ? ` Một số giờ còn trống: ${freeHints.join(', ')}.` : ''}`,
          draft,
          suggestions: freeHints.length ? freeHints : ['09:00', '14:00', '16:30'],
        });
      }

      // Kiểm tra khả dụng trước khi xin tên/SĐT
      let avail;
      try {
        avail = await this.appointments.availability({
          date: draft.date,
          serviceIds: draft.serviceIds,
          stylistId: draft.stylistId,
          branchId: draft.branchId,
        });
      } catch (err) {
        return finish({
          reply: err instanceof BusinessRuleError ? err.message : lang === 'en' ? 'Cannot check availability.' : 'Chưa thể kiểm tra giờ trống.',
          draft,
        });
      }
      const slot = avail.slots.find((s) => s.time === draft.time);
      if (!slot || !slot.available) {
        const free = avail.slots.filter((s) => s.available).slice(0, 4).map((s) => s.time);
        draft = { ...draft, time: null, awaitingSlot: 'time' };
        return finish({
          reply:
            lang === 'en'
              ? `Sorry, that time slot is unavailable.${free.length ? ` Available slots: ${free.join(', ')}.` : ''}`
              : `Rất tiếc khung giờ đó không còn trống.${free.length ? ` Giờ trống gợi ý: ${free.join(', ')}.` : ''}`,
          draft,
          suggestions: free,
        });
      }

      // Guest phải cung cấp tên & SĐT
      if (user?.role !== Role.CUSTOMER) {
        if (!draft.customerName) {
          draft = { ...draft, awaitingSlot: 'name' };
          return finish({
            reply: lang === 'en' ? 'Please share your full name for the booking:' : 'Cho mình xin họ tên của bạn để giữ chỗ nhé:',
            draft,
          });
        }
        if (!isSafePhone(draft.phone)) {
          draft = { ...draft, awaitingSlot: 'phone' };
          return finish({
            reply: lang === 'en' ? 'Please enter your phone number (e.g. 0901234567):' : 'Bạn cho mình xin số điện thoại liên hệ nhé (vd: 0901234567):',
            draft,
          });
        }
        if (!isValidGuestSessionId(meta.guestSessionId)) {
          throw new ForbiddenException('Thiếu định danh phiên trò chuyện hợp lệ (X-Chat-Session)');
        }
      }

      const selectedServices = ctx.services.filter((s) => draft.serviceIds.includes(s.id));

      const signed = this.tokens.sign({
        typ: 'CREATE_APPOINTMENT',
        accountId: user?.accountId ?? null,
        guestSessionId: user?.accountId == null ? meta.guestSessionId : null,
        data: {
          date: draft.date,
          time: draft.time,
          serviceIds: draft.serviceIds,
          branchId: avail.branch.id,
          stylistId: draft.stylistId ?? null,
          ...(user?.role !== Role.CUSTOMER
            ? { customer: { fullName: draft.customerName!, phone: draft.phone! } }
            : {}),
        },
      });

      return finish({
        reply:
          lang === 'en'
            ? `Slot ${draft.time} on ${draft.date} is available! Please review and confirm below.`
            : `Khung ${draft.time} ngày ${draft.date} còn trống! Bạn kiểm tra thông tin và bấm xác nhận bên dưới nhé.`,
        draft: null,
        confirmation: {
          actionType: 'CREATE_APPOINTMENT',
          actionToken: signed.token,
          expiresAt: signed.expiresAt,
          title: lang === 'en' ? 'Confirm Booking' : 'Xác nhận đặt lịch',
          fields: [
            { label: lang === 'en' ? 'Services' : 'Dịch vụ', value: selectedServices.map((s) => s.name).join(' + ') },
            { label: lang === 'en' ? 'Branch' : 'Chi nhánh', value: avail.branch.name },
            { label: lang === 'en' ? 'Time' : 'Thời gian', value: `${draft.date} · ${draft.time} (${avail.totalDuration} ${lang === 'en' ? 'min' : 'phút'})` },
            { label: lang === 'en' ? 'Estimated' : 'Tạm tính', value: fmtVnd(avail.totalPrice) },
            ...(user?.role !== Role.CUSTOMER && draft.customerName && draft.phone
              ? [{ label: lang === 'en' ? 'Guest' : 'Khách hàng', value: `${draft.customerName} · ${draft.phone}` }]
              : []),
          ],
          confirmLabel: lang === 'en' ? 'Confirm booking' : 'Xác nhận đặt lịch',
        },
      });
    }

    // --- FALLBACK (tự động đề xuất gặp nhân viên sau 2 lượt HELP liên tiếp) ---
    const nextHelpStreak = (typeof dto.draft?.helpStreak === 'number' ? dto.draft.helpStreak : 0) + 1;
    if (nextHelpStreak >= 2) {
      const h = this.handoffData(ctx);
      void this.deskEvents?.publishHandoff(currentDraft?.branchId ?? null, user?.role === Role.CUSTOMER);
      return finish({
        reply:
          lang === 'en'
            ? `It looks like you need direct assistance. Please reach our team via ${this.hotlineText(ctx, lang)} (${h.openTime}–${h.closeTime}), or choose an option below.`
            : `Có vẻ mình chưa hiểu đúng ý bạn. Để được hỗ trợ nhanh nhất, bạn có thể gọi ${this.hotlineText(ctx, lang)} (${h.openTime}–${h.closeTime}) hoặc chọn nhanh bên dưới nhé.`,
        handoff: h,
        draft: { ...(currentDraft ?? createEmptyDraft()), helpStreak: 0 },
        suggestions: this.quickActions(lang, user?.role === Role.CUSTOMER).slice(0, 4).map((q) => q.prompt),
        links: [{ label: lang === 'en' ? 'Booking page' : 'Trang đặt lịch', to: '/dat-lich' }],
      });
    }

    return finish({
      reply:
        lang === 'en'
          ? 'I can help you check prices, get hair service suggestions, view open slots, or book/manage your appointments. Choose a quick option below!'
          : 'Mình có thể hỗ trợ xem bảng giá, tư vấn dịch vụ tóc, kiểm tra giờ trống, đặt/đổi/hủy lịch. Bạn chọn nhanh bên dưới hoặc mô tả nhu cầu nhé!',
      draft: { ...(currentDraft ?? createEmptyDraft()), helpStreak: nextHelpStreak },
      suggestions: this.quickActions(lang, user?.role === Role.CUSTOMER).slice(0, 4).map((q) => q.prompt),
      links: [{ label: lang === 'en' ? 'Booking page' : 'Trang đặt lịch', to: '/dat-lich' }],
    });
  }

  async confirm(
    dto: CustomerAssistantConfirmDto,
    user: AuthUser | null,
    meta: { guestSessionId: string | null },
  ): Promise<CustomerAssistantResponse> {
    const started = Date.now();
    const lang: ChatLanguage = dto.language === 'en' ? 'en' : 'vi';
    const ctx = await this.loadPublicContext();

    const payload = this.tokens.verifyAndConsume({
      token: dto.actionToken,
      accountId: user?.accountId ?? null,
      guestSessionId: user?.accountId == null ? meta.guestSessionId : null,
    });

    const data = payload.data ?? {};

    if (payload.typ === 'CREATE_APPOINTMENT') {
      try {
        const created = await this.appointments.create(
          {
            date: String(data.date),
            time: String(data.time),
            serviceIds: Array.isArray(data.serviceIds) ? data.serviceIds.map(Number) : [],
            branchId: data.branchId != null ? Number(data.branchId) : null,
            stylistId: data.stylistId != null ? Number(data.stylistId) : null,
            customer:
              user?.role === Role.CUSTOMER
                ? undefined
                : (data.customer as { fullName: string; phone: string } | undefined),
            note: 'Đặt qua Trợ lý Atelier',
          },
          user,
        );
        const response: CustomerAssistantResponse = {
          reply:
            lang === 'en'
              ? `Booking confirmed! Code: ${created.code} (${vnDateString(created.startAt)} ${vnTimeString(created.startAt)}).`
              : `Đặt lịch thành công! Mã lịch: ${created.code} (${vnDateString(created.startAt)} lúc ${vnTimeString(created.startAt)}).`,
          mode: 'fast',
          elapsedMs: Date.now() - started,
          draft: null,
          links: [
            user?.role === Role.CUSTOMER
              ? { label: lang === 'en' ? 'View my appointments' : 'Xem lịch hẹn của tôi', to: '/tai-khoan#lich-hen' }
              : { label: lang === 'en' ? 'Booking page' : 'Trang đặt lịch', to: '/dat-lich' },
          ],
        };
        if (this.history && user?.role === Role.CUSTOMER && user.customerId != null) {
          await this.history.recordAssistantMessage({
            customerId: user.customerId,
            accountId: user.accountId,
            language: lang,
            reply: response.reply,
            mode: 'fast',
            links: response.links,
          });
        }
        return response;
      } catch (err) {
        const body = err instanceof BusinessRuleError ? (err.getResponse() as { rule?: string }) : null;
        if (body?.rule === 'BR-OPEN') {
          // Thông điệp trung tính, không lộ placeholder [SỐ HOTLINE] hay oracle bùng lịch
          throw new BadRequestException(
            lang === 'en'
              ? `Unable to create another online booking right now. Please sign in to manage existing appointments or contact ${this.hotlineText(ctx, lang)}.`
              : `Hiện chưa thể tạo thêm lịch trực tuyến mới. Bạn vui lòng đăng nhập để quản lý lịch đã đặt hoặc liên hệ ${this.hotlineText(ctx, lang)}.`,
          );
        }
        throw err;
      }
    }

    if (payload.typ === 'CANCEL_APPOINTMENT') {
      this.assertCustomerAccount(user);
      const id = Number(data.appointmentId);
      if (!Number.isInteger(id) || id <= 0) throw new BadRequestException('Mã lịch không hợp lệ');
      const cancelled = await this.appointments.cancel(id, 'Khách hủy qua Trợ lý Atelier', user);
      const response: CustomerAssistantResponse = {
        reply:
          lang === 'en'
            ? `Appointment ${cancelled.code} has been cancelled.`
            : `Đã hủy lịch hẹn ${cancelled.code} thành công.`,
        mode: 'fast',
        elapsedMs: Date.now() - started,
        draft: null,
        links: [{ label: lang === 'en' ? 'My appointments' : 'Lịch hẹn của tôi', to: '/tai-khoan#lich-hen' }],
      };
      if (this.history) {
        await this.history.recordAssistantMessage({
          customerId: user.customerId,
          accountId: user.accountId,
          language: lang,
          reply: response.reply,
          mode: 'fast',
          links: response.links,
        });
      }
      return response;
    }

    if (payload.typ === 'RESCHEDULE_APPOINTMENT') {
      this.assertCustomerAccount(user);
      const id = Number(data.appointmentId);
      if (!Number.isInteger(id) || id <= 0) throw new BadRequestException('Mã lịch không hợp lệ');
      const updated = await this.appointments.reschedule(
        id,
        {
          date: String(data.date),
          time: String(data.time),
          stylistId: data.stylistId != null ? Number(data.stylistId) : null,
          reason: 'Khách đổi lịch qua Trợ lý Atelier',
        },
        user,
      );
      const response: CustomerAssistantResponse = {
        reply:
          lang === 'en'
            ? `Appointment ${updated.code} has been rescheduled to ${vnDateString(updated.startAt)} at ${vnTimeString(updated.startAt)}.`
            : `Đã đổi lịch ${updated.code} sang ${vnDateString(updated.startAt)} lúc ${vnTimeString(updated.startAt)}.`,
        mode: 'fast',
        elapsedMs: Date.now() - started,
        draft: null,
        links: [{ label: lang === 'en' ? 'My appointments' : 'Lịch hẹn của tôi', to: '/tai-khoan#lich-hen' }],
      };
      if (this.history) {
        await this.history.recordAssistantMessage({
          customerId: user.customerId,
          accountId: user.accountId,
          language: lang,
          reply: response.reply,
          mode: 'fast',
          links: response.links,
        });
      }
      return response;
    }

    throw new BadRequestException('Loại thao tác không được hỗ trợ');
  }

  async getHistory(user: AuthUser | null, limit = 30) {
    this.assertCustomerAccount(user);
    if (!this.history) return { conversationId: null, messages: [] };
    return this.history.getHistory(user.customerId, limit);
  }

  async clearHistory(user: AuthUser | null) {
    this.assertCustomerAccount(user);
    if (!this.history) return { cleared: 0 };
    return this.history.clearHistory(user.customerId);
  }

  /** Format 1 event SSE an toàn. */
  static formatSse(event: CustomerSseEvent): string {
    return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
  }
}

function addDaysQuick(today: string, days: number): string {
  const d = vnDateTime(today, '12:00');
  return vnDateString(addMinutes(d, days * 24 * 60));
}
