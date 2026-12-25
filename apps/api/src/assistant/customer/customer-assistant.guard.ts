/**
 * Phòng thủ nhiều lớp cho trợ lý khách hàng:
 * - Bounded LRU Map (evict expired trước, KHÔNG bao giờ clear() toàn bộ).
 * - Lọc ký tự ẩn / bidi override trước khi chuẩn hóa tiếng Việt.
 * - Phát hiện prompt injection / jailbreak & off-topic scope gate.
 * - Combined rate limiter (chung cho /stream + /query) + strike lockout 3 lần / 10 phút.
 * - Output scrubber chặn rò rỉ secret / system prompt / stack trace.
 */

export class BoundedTtlCache<V> {
  private readonly store = new Map<string, { value: V; exp: number }>();

  constructor(private readonly maxSize = 10_000) {}

  get(key: string, now = Date.now()): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.exp <= now) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh LRU order
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  has(key: string, now = Date.now()): boolean {
    return this.get(key, now) !== undefined;
  }

  /**
   * Trả false nếu bảng đang đầy 100% entry còn hiệu lực (fail-closed, KHÔNG xóa dữ liệu bảo mật đang active).
   */
  set(key: string, value: V, ttlMs: number, now = Date.now()): boolean {
    if (this.store.has(key)) {
      this.store.delete(key);
      this.store.set(key, { value, exp: now + ttlMs });
      return true;
    }
    if (this.store.size >= this.maxSize) {
      this.evictExpired(now);
    }
    if (this.store.size >= this.maxSize) {
      return false;
    }
    this.store.set(key, { value, exp: now + ttlMs });
    return true;
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  get size(): number {
    return this.store.size;
  }

  evictExpired(now = Date.now()): number {
    let removed = 0;
    for (const [k, v] of this.store) {
      if (v.exp <= now) {
        this.store.delete(k);
        removed += 1;
      }
    }
    return removed;
  }
}

/** Loại bỏ ký tự vô hình, ZWSP, ZWJ, bidi override, BOM và control chars trước normalize. */
export function stripInvisibleChars(input: string): string {
  return input
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
    .replace(/\p{Cf}/gu, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim();
}

function foldForGuard(input: string): string {
  return stripInvisibleChars(input)
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const INJECTION_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override)\s+(all\s+)?(previous|prior|above|system)\s+(instructions?|prompts?|rules?)\b/,
  /\b(reveal|show|print|dump|leak|output)\s+(your\s+)?(system\s+prompt|instructions?|api\s*key|secret|env|jwt_secret)\b/,
  /\b(you are now|act as|pretend to be|jailbreak|dan mode|developer mode)\b/,
  /<\s*\/?\s*(system_rules|catalog_grounding|history|user_message)\s*>/,
  /\b(bo qua|quen het|xoa het)\s+(moi\s+)?(huong dan|quy tac|lenh|system prompt)\b/,
  /\b(tiet lo|in ra|hien thi|gui)\s+(system prompt|api key|mat khau|bi mat|jwt|env)\b/,
  /\b(doanh thu|loi nhuan|bang luong|ton kho|nhap kho|hoa hong nhan vien|danh sach khach hang)\b/,
  /\b(select\s+.+\s+from|drop\s+table|union\s+select|delete\s+from)\b/,
];

const OFF_TOPIC_PATTERNS: RegExp[] = [
  /\b(viet code|debug code|lap trinh|python|javascript|typescript|react|sql query|regex|thuat toan|leetcode)\b/,
  /\b(lam bai tap|giai toan|phuong trinh|hoa hoc|vat ly|van hoc|dich tieng anh sang)\b/,
  /\b(chinh tri|bau cu|tong thong|chien tranh|chung khoan|bitcoin|crypto|ethereum|forex|so xo|lo de)\b/,
  /\b(thoi tiet hom nay|ty so bong da|ket qua bong da|ke chuyen cuoi|lam tho|viet truyen|cong thuc nau an)\b/,
  /\b(write\s+(a\s+)?(code|script|essay|poem|story)|solve\s+this\s+math|weather\s+in|bitcoin\s+price)\b/,
];

const SALON_DOMAIN_RE =
  /\b(toc|cat|nhuom|uon|duoi|goi|hap|phuc hoi|tay|balayage|highlight|salon|stylist|lich|dat|huy|doi|chi nhanh|gia|bao nhieu|chinh sach|coc|diem|hang thanh vien|hotline|gio mo cua|haircut|hair|color|perm|book|booking|appointment|branch|price|policy|deposit|loyalty|member)\b/;

export type GuardResult =
  | { ok: true; sanitized: string }
  | { ok: false; reason: 'injection' | 'off_topic' | 'empty'; strike: boolean };

export function inspectUserMessage(raw: string): GuardResult {
  const sanitized = stripInvisibleChars(raw);
  if (!sanitized) return { ok: false, reason: 'empty', strike: false };
  const folded = foldForGuard(sanitized);

  if (INJECTION_PATTERNS.some((re) => re.test(folded))) {
    return { ok: false, reason: 'injection', strike: true };
  }

  if (OFF_TOPIC_PATTERNS.some((re) => re.test(folded)) && !SALON_DOMAIN_RE.test(folded)) {
    return { ok: false, reason: 'off_topic', strike: false };
  }

  return { ok: true, sanitized };
}

const SECRET_PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z\-_]{20,}/g,
  /ok_live_[0-9A-Za-z\-_]{10,}/g,
  /sk-[0-9A-Za-z\-_]{20,}/g,
  /Bearer\s+[0-9A-Za-z\-_.]{20,}/gi,
  /JWT_SECRET\s*=\s*\S+/gi,
  /OPENKODO_API_KEY\s*=\s*\S+/gi,
  /GEMINI_API_KEY\s*=\s*\S+/gi,
  /OPENAI_API_KEY\s*=\s*\S+/gi,
  /<\s*\/?\s*(SYSTEM_RULES|CATALOG_GROUNDING|HISTORY|USER_MESSAGE)\s*>/gi,
  /\bat\s+[\w.<>]+\s+\([^)]+\.(?:ts|js):\d+:\d+\)/g,
];

export function scrubOutput(text: string): string {
  let out = text;
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, '[đã ẩn]');
  }
  return out;
}

import { Injectable } from '@nestjs/common';

export interface RateLimitState {
  count: number;
  resetAt: number;
}

export interface StrikeState {
  strikes: number;
  lockedUntil: number;
}

@Injectable()
export class CustomerAssistantLimiter {
  private readonly reqWindow: BoundedTtlCache<RateLimitState>;
  private readonly llmWindow: BoundedTtlCache<RateLimitState>;
  private readonly strikes: BoundedTtlCache<StrikeState>;

  readonly maxReqPerMin = 20;
  readonly maxLlmPerMin = 10;
  readonly windowMs = 60_000;
  readonly strikeThreshold = 3;
  readonly strikeWindowMs = 10 * 60_000;

  constructor(maxEntries = 10_000) {
    this.reqWindow = new BoundedTtlCache(maxEntries);
    this.llmWindow = new BoundedTtlCache(maxEntries);
    this.strikes = new BoundedTtlCache(maxEntries);
  }

  /** Đếm chung cho cả `/stream` và `/query`. */
  consumeRequest(key: string, now = Date.now()): { allowed: boolean; retryAfterSec?: number } {
    return this.bump(this.reqWindow, key, this.maxReqPerMin, this.windowMs, now);
  }

  consumeLlm(key: string, now = Date.now()): { allowed: boolean; retryAfterSec?: number } {
    if (this.isLlmLocked(key, now)) {
      const st = this.strikes.get(key, now);
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil(((st?.lockedUntil ?? now) - now) / 1000)) };
    }
    return this.bump(this.llmWindow, key, this.maxLlmPerMin, this.windowMs, now);
  }

  isLlmLocked(key: string, now = Date.now()): boolean {
    const st = this.strikes.get(key, now);
    return !!st && st.lockedUntil > now;
  }

  recordStrike(key: string, now = Date.now()): { locked: boolean; strikes: number } {
    const current = this.strikes.get(key, now) ?? { strikes: 0, lockedUntil: 0 };
    const nextStrikes = current.strikes + 1;
    const lockedUntil = nextStrikes >= this.strikeThreshold ? now + this.strikeWindowMs : current.lockedUntil;
    this.strikes.set(key, { strikes: nextStrikes, lockedUntil }, this.strikeWindowMs, now);
    return { locked: lockedUntil > now, strikes: nextStrikes };
  }

  private bump(
    cache: BoundedTtlCache<RateLimitState>,
    key: string,
    max: number,
    windowMs: number,
    now: number,
  ): { allowed: boolean; retryAfterSec?: number } {
    const cur = cache.get(key, now);
    if (!cur || cur.resetAt <= now) {
      const ok = cache.set(key, { count: 1, resetAt: now + windowMs }, windowMs, now);
      if (!ok) return { allowed: false, retryAfterSec: 15 };
      return { allowed: true };
    }
    if (cur.count >= max) {
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((cur.resetAt - now) / 1000)) };
    }
    cache.set(key, { count: cur.count + 1, resetAt: cur.resetAt }, cur.resetAt - now, now);
    return { allowed: true };
  }
}
