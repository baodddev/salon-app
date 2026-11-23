import { applyDecorators, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

export const RATE_LIMIT_KEY = 'rateLimit';

/** Giới hạn `max` lần / `windowSec` giây cho mỗi IP trên endpoint này. */
export const RateLimit = (max: number, windowSec: number) =>
  applyDecorators(SetMetadata(RATE_LIMIT_KEY, true), Throttle({ default: { limit: max, ttl: windowSec * 1000 } }));

/**
 * Cấu hình @nestjs/throttler. Giới hạn thật nằm ở từng `@RateLimit`; số mặc định dưới đây không dùng tới
 * vì endpoint không gắn `@RateLimit` được bỏ qua.
 * shortcut: bộ đếm trong bộ nhớ, chỉ đúng với một instance API; chạy nhiều instance thì thêm storage Redis.
 */
export const RateLimitModule = ThrottlerModule.forRoot({
  throttlers: [{ ttl: 60_000, limit: 60 }],
  errorMessage: 'Thao tác quá nhanh, vui lòng thử lại sau ít phút',
});

/** Chỉ đếm các endpoint có `@RateLimit` (đăng nhập, đăng ký, quên mật khẩu, đặt lịch). */
@Injectable()
export class RateLimitGuard extends ThrottlerGuard {
  protected async shouldSkip(ctx: ExecutionContext): Promise<boolean> {
    return !this.reflector.get<boolean>(RATE_LIMIT_KEY, ctx.getHandler());
  }
}
