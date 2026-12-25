import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { scrubOutput, stripInvisibleChars } from './customer-assistant.guard';
import { ChatLanguage } from './customer-assistant.types';
import { CustomerChatConversation, CustomerChatMessage } from './customer-chat.entities';

export interface SavedChatCardView {
  title: string;
  subtitle?: string;
  rows: { label: string; value: string; tone?: 'ok' | 'warn' | 'bad' | 'info' | 'muted' }[];
}

export interface SavedChatMessageView {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  mode?: string | null;
  links?: { label: string; to: string }[];
  cards?: SavedChatCardView[];
  createdAt: string;
}

const ALLOWED_TONES = new Set(['ok', 'warn', 'bad', 'info', 'muted']);

/** Lưu thẻ chỉ đọc (bỏ toàn bộ `actions` để không replay nút/prompt cũ sau reload). */
export function sanitizeCards(
  cards: { title: string; subtitle?: string; rows: { label: string; value: string; tone?: string }[] }[] | undefined,
): SavedChatCardView[] | null {
  if (!cards?.length) return null;
  const safe = cards.slice(0, 3).map((c) => ({
    title: sanitizeStoredText(String(c.title ?? ''), 120),
    ...(c.subtitle ? { subtitle: sanitizeStoredText(String(c.subtitle), 160) } : {}),
    rows: (Array.isArray(c.rows) ? c.rows : []).slice(0, 10).map((r) => ({
      label: sanitizeStoredText(String(r.label ?? ''), 120),
      value: sanitizeStoredText(String(r.value ?? ''), 200),
      ...(r.tone && ALLOWED_TONES.has(r.tone) ? { tone: r.tone as SavedChatCardView['rows'][number]['tone'] } : {}),
    })),
  }));
  return safe.length ? safe : null;
}

function sanitizeLinks(links: { label: string; to: string }[] | undefined): { label: string; to: string }[] | null {
  if (!links?.length) return null;
  const safe = links
    .filter((l) => typeof l.label === 'string' && typeof l.to === 'string' && l.to.startsWith('/') && !l.to.startsWith('//'))
    .slice(0, 5)
    .map((l) => ({ label: l.label.slice(0, 60), to: l.to.slice(0, 120) }));
  return safe.length ? safe : null;
}

function sanitizeStoredText(text: string, maxLen = 2000): string {
  return scrubOutput(stripInvisibleChars(text)).slice(0, maxLen);
}

@Injectable()
export class CustomerChatHistoryService {
  private readonly logger = new Logger('CustomerChatHistory');

  constructor(
    @InjectRepository(CustomerChatConversation)
    private readonly convs: Repository<CustomerChatConversation>,
    @InjectRepository(CustomerChatMessage)
    private readonly msgs: Repository<CustomerChatMessage>,
  ) {}

  async getHistory(customerId: number, limit = 30): Promise<{ conversationId: number | null; messages: SavedChatMessageView[] }> {
    const conv = await this.convs.findOne({
      where: { customerId, active: true },
      order: { lastMessageAt: 'DESC', id: 'DESC' },
    });
    if (!conv) return { conversationId: null, messages: [] };

    const take = Math.min(Math.max(limit, 1), 60);
    const rows = await this.msgs.find({
      where: { conversationId: conv.id },
      order: { id: 'DESC' },
      take,
    });
    rows.reverse();

    return {
      conversationId: conv.id,
      messages: rows.map((r) => ({
        id: `db-${r.id}`,
        role: r.role,
        text: r.content,
        mode: r.mode,
        links: r.links ?? undefined,
        cards: (r.cards as SavedChatCardView[] | null) ?? undefined,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  private async ensureActiveConversation(
    customerId: number,
    accountId: number,
    language: ChatLanguage,
  ): Promise<CustomerChatConversation> {
    let conv = await this.convs.findOne({
      where: { customerId, active: true },
      order: { lastMessageAt: 'DESC', id: 'DESC' },
    });
    const now = new Date();
    if (!conv) {
      conv = await this.convs.save(
        this.convs.create({
          customerId,
          accountId,
          language,
          active: true,
          lastMessageAt: now,
        }),
      );
    } else {
      conv.lastMessageAt = now;
      conv.language = language;
      await this.convs.save(conv);
    }
    return conv;
  }

  async recordTurn(params: {
    customerId: number;
    accountId: number;
    language: ChatLanguage;
    userMessage: string;
    assistantReply: string;
    mode: string;
    links?: { label: string; to: string }[];
    cards?: { title: string; subtitle?: string; rows: { label: string; value: string; tone?: string }[] }[];
  }): Promise<void> {
    try {
      const conv = await this.ensureActiveConversation(params.customerId, params.accountId, params.language);
      await this.msgs.save([
        this.msgs.create({
          conversationId: conv.id,
          role: 'user',
          content: sanitizeStoredText(params.userMessage, 500),
          mode: null,
          links: null,
          cards: null,
        }),
        this.msgs.create({
          conversationId: conv.id,
          role: 'assistant',
          content: sanitizeStoredText(params.assistantReply, 2000),
          mode: params.mode,
          links: sanitizeLinks(params.links),
          cards: sanitizeCards(params.cards),
        }),
      ]);
    } catch (err) {
      this.logger.debug(`Skip saving chat turn: ${(err as Error).message}`);
    }
  }

  async recordAssistantMessage(params: {
    customerId: number;
    accountId: number;
    language: ChatLanguage;
    reply: string;
    mode?: string;
    links?: { label: string; to: string }[];
  }): Promise<void> {
    try {
      const conv = await this.ensureActiveConversation(params.customerId, params.accountId, params.language);
      await this.msgs.save(
        this.msgs.create({
          conversationId: conv.id,
          role: 'assistant',
          content: sanitizeStoredText(params.reply, 2000),
          mode: params.mode ?? 'fast',
          links: sanitizeLinks(params.links),
        }),
      );
    } catch (err) {
      this.logger.debug(`Skip saving confirm reply: ${(err as Error).message}`);
    }
  }

  async clearHistory(customerId: number): Promise<{ cleared: number }> {
    const res = await this.convs.delete({ customerId });
    return { cleared: res.affected ?? 0 };
  }
}
