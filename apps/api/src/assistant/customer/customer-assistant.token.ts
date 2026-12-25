import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { BoundedTtlCache } from './customer-assistant.guard';
import { CustomerActionType } from './customer-assistant.types';

export interface ActionTokenPayload {
  v: 1;
  typ: CustomerActionType;
  sub: number | null;
  sid: string | null;
  jti: string;
  iat: number;
  exp: number;
  data: Record<string, unknown>;
}

const DEFAULT_TTL_SEC = 300;
const INSECURE_DEFAULTS = new Set(['', 'dev-secret', 'change-this-jwt-secret-in-production']);

export function deriveActionSecret(env: NodeJS.ProcessEnv = process.env): Buffer {
  const base = (env.JWT_SECRET ?? '').trim();
  if (env.NODE_ENV === 'production' && INSECURE_DEFAULTS.has(base)) {
    throw new Error('JWT_SECRET phải được cấu hình mạnh khi chạy production');
  }
  const effective = base || 'dev-secret';
  return createHash('sha256').update(`customer-assistant-hitl:v1:${effective}`).digest();
}

export function hashChatSession(rawSessionId: string): string {
  return createHash('sha256').update(`sid:v1:${rawSessionId.trim()}`).digest('hex');
}

export function isValidGuestSessionId(raw: string | undefined | null): raw is string {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  return trimmed.length >= 22 && trimmed.length <= 128 && /^[A-Za-z0-9\-_]+$/.test(trimmed);
}

/**
 * Ký & xác minh HMAC actionToken cho thao tác ghi (đặt / hủy / đổi lịch).
 * - Logged-in: ràng buộc `sub = accountId`.
 * - Guest: ràng buộc `sid = SHA-256(X-Chat-Session)` (không bao giờ cho phép `null === null`).
 * - Replay protection bằng bounded LRU (TTL = 5 phút, fail-closed nếu đầy).
 */
@Injectable()
export class CustomerActionTokenService {
  private readonly secret: Buffer;
  private readonly usedJti: BoundedTtlCache<true>;

  constructor(env: NodeJS.ProcessEnv = process.env, maxReplayEntries = 10_000) {
    this.secret = deriveActionSecret(env);
    this.usedJti = new BoundedTtlCache(maxReplayEntries);
  }

  sign(params: {
    typ: CustomerActionType;
    accountId: number | null;
    guestSessionId: string | null;
    data: Record<string, unknown>;
    ttlSec?: number;
    nowSec?: number;
  }): { token: string; expiresAt: string } {
    if (params.accountId == null && !isValidGuestSessionId(params.guestSessionId)) {
      throw new ForbiddenException('Thiếu định danh phiên trò chuyện hợp lệ để xác nhận thao tác');
    }
    const iat = params.nowSec ?? Math.floor(Date.now() / 1000);
    const ttl = params.ttlSec ?? DEFAULT_TTL_SEC;
    const exp = iat + ttl;
    const payload: ActionTokenPayload = {
      v: 1,
      typ: params.typ,
      sub: params.accountId ?? null,
      sid: params.accountId == null ? hashChatSession(params.guestSessionId!) : null,
      jti: randomBytes(16).toString('base64url'),
      iat,
      exp,
      data: params.data,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = createHmac('sha256', this.secret).update(encoded).digest('base64url');
    return {
      token: `${encoded}.${sig}`,
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }

  verifyAndConsume(params: {
    token: string;
    accountId: number | null;
    guestSessionId: string | null;
    nowSec?: number;
  }): ActionTokenPayload {
    const parts = (params.token ?? '').split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new ForbiddenException('Mã xác nhận không hợp lệ');
    }
    const [encoded, sig] = parts;
    const expectedSig = createHmac('sha256', this.secret).update(encoded).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      throw new ForbiddenException('Chữ ký mã xác nhận không hợp lệ');
    }

    let payload: ActionTokenPayload;
    try {
      payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as ActionTokenPayload;
    } catch {
      throw new ForbiddenException('Mã xác nhận bị hỏng');
    }

    if (payload?.v !== 1 || !payload.jti || !payload.typ || typeof payload.exp !== 'number') {
      throw new ForbiddenException('Mã xác nhận không hợp lệ');
    }

    const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
    if (payload.exp <= nowSec) {
      throw new ForbiddenException('Mã xác nhận đã hết hạn — vui lòng gửi lại yêu cầu');
    }

    // Ràng buộc chủ sở hữu chặt (không bao giờ cho phép null === null)
    if (payload.sub != null) {
      if (params.accountId == null || params.accountId !== payload.sub) {
        throw new ForbiddenException('Mã xác nhận không thuộc tài khoản hiện tại');
      }
    } else if (payload.sid != null) {
      if (!isValidGuestSessionId(params.guestSessionId)) {
        throw new ForbiddenException('Thiếu phiên trò chuyện hợp lệ để xác nhận');
      }
      const actual = Buffer.from(hashChatSession(params.guestSessionId));
      const target = Buffer.from(payload.sid);
      if (actual.length !== target.length || !timingSafeEqual(actual, target)) {
        throw new ForbiddenException('Mã xác nhận không thuộc phiên trò chuyện này');
      }
    } else {
      throw new ForbiddenException('Mã xác nhận thiếu thông tin ràng buộc phiên');
    }

    // Chống replay (bounded LRU, fail-closed nếu bảng đầy)
    const nowMs = nowSec * 1000;
    if (this.usedJti.has(payload.jti, nowMs)) {
      throw new ForbiddenException('Yêu cầu này đã được xác nhận trước đó');
    }
    const remainingMs = Math.max(1000, (payload.exp - nowSec) * 1000);
    const stored = this.usedJti.set(payload.jti, true, remainingMs, nowMs);
    if (!stored) {
      throw new ForbiddenException('Hệ thống đang bận, vui lòng thử lại sau ít phút');
    }

    return payload;
  }
}
