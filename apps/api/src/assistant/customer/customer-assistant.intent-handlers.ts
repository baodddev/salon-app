import { fmtVnd } from '../../common/format';
import { isLlmConfigured } from '../assistant.llm';
import { scoreServicesForConsultation, parseCustomerMessage } from './customer-assistant.engine';
import type { CustomerAssistantLimiter } from './customer-assistant.guard';
import { generateCustomerReplyWithLlm } from './customer-assistant.llm';
import type { PublicSalonContext } from './customer-assistant.rag';
import type { CustomerHairMemorySummary } from './customer-hair-memory';
import type {
  ChatLanguage,
  CustomerAssistantQueryDto,
  CustomerAssistantResponse,
  CustomerCardRow,
  CustomerIntent,
} from './customer-assistant.types';

export interface CustomerIntentContext {
  lang: ChatLanguage;
  ctx: PublicSalonContext;
  entities: ReturnType<typeof parseCustomerMessage>['entities'];
  sanitizedMessage: string;
  dto: CustomerAssistantQueryDto;
  rlKey: string;
  limiter: CustomerAssistantLimiter;
  hairMemory?: CustomerHairMemorySummary | null;
  onStatus?: (phase: 'checking' | 'searching' | 'thinking' | 'drafting', label: string) => void;
  onDelta?: (text: string) => void;
  signal?: AbortSignal;
  finish: (
    partial: Omit<CustomerAssistantResponse, 'mode' | 'elapsedMs'>,
    mode?: 'fast' | 'llm' | 'guard',
  ) => CustomerAssistantResponse | Promise<CustomerAssistantResponse>;
}

/** Command / Handler Pattern cho từng intent của CustomerAssistant (OCP + SRP). */
export interface CustomerIntentHandler {
  readonly intent: CustomerIntent;
  handle(input: CustomerIntentContext): Promise<CustomerAssistantResponse>;
}

export class ServiceInfoHandler implements CustomerIntentHandler {
  readonly intent: CustomerIntent = 'SERVICE_INFO';

  async handle({ lang, ctx, entities, finish }: CustomerIntentContext): Promise<CustomerAssistantResponse> {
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
}

export class BranchInfoHandler implements CustomerIntentHandler {
  readonly intent: CustomerIntent = 'BRANCH_INFO';

  async handle({ lang, ctx, finish }: CustomerIntentContext): Promise<CustomerAssistantResponse> {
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
}

export class PolicyInfoHandler implements CustomerIntentHandler {
  readonly intent: CustomerIntent = 'POLICY_INFO';

  async handle({ lang, ctx, finish }: CustomerIntentContext): Promise<CustomerAssistantResponse> {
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
}

export class StylistInfoHandler implements CustomerIntentHandler {
  readonly intent: CustomerIntent = 'STYLIST_INFO';

  async handle({ lang, ctx, finish }: CustomerIntentContext): Promise<CustomerAssistantResponse> {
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
}

export class ConsultHandler implements CustomerIntentHandler {
  readonly intent: CustomerIntent = 'CONSULT';

  async handle({
    lang,
    ctx,
    entities,
    sanitizedMessage,
    dto,
    rlKey,
    limiter,
    hairMemory,
    onStatus,
    onDelta,
    signal,
    finish,
  }: CustomerIntentContext): Promise<CustomerAssistantResponse> {
    const recommended = scoreServicesForConsultation(
      ctx.services,
      entities.hairGoal,
      entities.budget,
      entities.audienceHint,
    );
    const enrichedMessage = hairMemory
      ? `${sanitizedMessage}\n\n[${hairMemory.textForPrompt}]`
      : sanitizedMessage;
    let llmText: string | null = null;
    if (isLlmConfigured() && !limiter.isLlmLocked(rlKey)) {
      const llmQuota = limiter.consumeLlm(rlKey);
      if (llmQuota.allowed) {
        onStatus?.('drafting', lang === 'en' ? 'Preparing personalized advice...' : 'Đang tư vấn dịch vụ phù hợp...');
        llmText = await generateCustomerReplyWithLlm({
          message: enrichedMessage,
          history: dto.history,
          language: lang,
          ctx,
          signal,
          onDelta,
        });
      }
    }
    const fallbackReply =
      lang === 'en'
        ? `Based on your needs${entities.budget ? ` (budget ~${fmtVnd(entities.budget)})` : ''}${hairMemory ? ' and your past hair history' : ''}, here are my top recommendations:`
        : `Dựa theo nhu cầu${entities.budget ? ` (ngân sách khoảng ${fmtVnd(entities.budget)})` : ''}${hairMemory ? ' và lịch sử làm tóc của bạn' : ''}, mình gợi ý các dịch vụ phù hợp nhất:`;

    const cards = [
      ...(hairMemory ? [hairMemory.card] : []),
      ...(recommended.length
        ? [
            {
              title: lang === 'en' ? 'Recommended Services' : 'Gợi ý dịch vụ phù hợp',
              rows: recommended.map((s) => ({
                label: s.name,
                value: `${s.priceFrom ? (lang === 'en' ? 'From ' : 'Từ ') : ''}${fmtVnd(s.basePrice)} · ${s.durationMinutes} ${lang === 'en' ? 'min' : 'phút'}`,
                tone: 'ok' as const,
                actions: [
                  {
                    label: lang === 'en' ? 'Book this' : 'Đặt dịch vụ này',
                    prompt: lang === 'en' ? `Book ${s.name}` : `Đặt lịch ${s.name}`,
                  },
                ],
              })),
            },
          ]
        : []),
    ];

    return finish(
      {
        reply: llmText || fallbackReply,
        cards: cards.length ? cards : undefined,
      },
      llmText ? 'llm' : 'fast',
    );
  }
}

export class CustomerIntentRegistry {
  private readonly handlers = new Map<CustomerIntent, CustomerIntentHandler>();

  constructor(
    handlers: CustomerIntentHandler[] = [
      new ServiceInfoHandler(),
      new BranchInfoHandler(),
      new PolicyInfoHandler(),
      new StylistInfoHandler(),
      new ConsultHandler(),
    ],
  ) {
    for (const h of handlers) this.register(h);
  }

  register(handler: CustomerIntentHandler): void {
    this.handlers.set(handler.intent, handler);
  }

  async dispatch(intent: CustomerIntent, input: CustomerIntentContext): Promise<CustomerAssistantResponse | null> {
    const handler = this.handlers.get(intent);
    if (!handler) return null;
    return handler.handle(input);
  }
}
