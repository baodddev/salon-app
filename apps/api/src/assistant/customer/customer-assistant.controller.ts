import { Body, Controller, Delete, Get, HttpCode, HttpException, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthUser, CurrentUser, Public } from '../../common/auth.decorators';
import { RateLimit } from '../../common/rate-limit';
import { CustomerStrictAuthGuard } from './customer-assistant.auth.guard';
import { CustomerAssistantService } from './customer-assistant.service';
import {
  ChatLanguage,
  CustomerAssistantConfirmDto,
  CustomerAssistantQueryDto,
} from './customer-assistant.types';

function readGuestSessionId(req: Request): string | null {
  const raw = req.headers['x-chat-session'];
  if (Array.isArray(raw)) return raw[0] ?? null;
  return typeof raw === 'string' ? raw : null;
}

function readClientIp(req: Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

@ApiTags('customer-assistant')
@Public()
@UseGuards(CustomerStrictAuthGuard)
@Controller('customer-assistant')
export class CustomerAssistantController {
  constructor(private readonly svc: CustomerAssistantService) {}

  @RateLimit(60, 60)
  @Get('meta')
  meta(@Query('language') language: string | undefined, @CurrentUser() user: AuthUser | null) {
    const lang: ChatLanguage = language === 'en' ? 'en' : 'vi';
    return this.svc.meta(lang, user);
  }

  @RateLimit(30, 60)
  @Get('history')
  getHistory(@CurrentUser() user: AuthUser | null, @Query('limit') limit?: string) {
    const parsed = limit ? Number(limit) : 30;
    const safeLimit = Number.isFinite(parsed) ? Math.min(Math.max(Math.round(parsed), 1), 60) : 30;
    return this.svc.getHistory(user, safeLimit);
  }

  @RateLimit(20, 60)
  @Delete('history')
  clearHistory(@CurrentUser() user: AuthUser | null) {
    return this.svc.clearHistory(user);
  }

  /**
   * Streaming SSE:
   * - Rate limit chung trong CustomerAssistantService (20 req/min, 10 LLM/min dùng chung với `/query`).
   * - Hủy upstream LLM ngay khi client đóng kết nối (`req.on('close')`).
   */
  @HttpCode(200)
  @Post('stream')
  async stream(
    @Body() dto: CustomerAssistantQueryDto,
    @CurrentUser() user: AuthUser | null,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const abortController = new AbortController();
    let closed = false;
    const onClose = () => {
      if (!closed) {
        closed = true;
        abortController.abort();
      }
    };
    req.on('close', onClose);
    res.on('close', onClose);

    const write = (line: string) => {
      if (!closed && !res.writableEnded) {
        res.write(line);
      }
    };

    try {
      const result = await this.svc.query(
        dto,
        user,
        { ip: readClientIp(req), guestSessionId: readGuestSessionId(req) },
        {
          signal: abortController.signal,
          onStatus: (phase, label) => write(CustomerAssistantService.formatSse({ type: 'status', phase, label })),
          onDelta: (text) => write(CustomerAssistantService.formatSse({ type: 'delta', text })),
        },
      );
      write(CustomerAssistantService.formatSse({ type: 'final', data: result }));
    } catch (err) {
      if (!closed) {
        const status = err instanceof HttpException ? err.getStatus() : 500;
        const message =
          err instanceof HttpException
            ? err.message
            : dto.language === 'en'
              ? 'Something went wrong. Please try again.'
              : 'Có lỗi xảy ra, vui lòng thử lại sau ít phút.';
        write(CustomerAssistantService.formatSse({ type: 'error', status, message }));
      }
    } finally {
      req.off('close', onClose);
      res.off('close', onClose);
      if (!res.writableEnded) res.end();
    }
  }

  /** JSON fallback dùng chung combined rate limit với `/stream`. */
  @Post('query')
  query(
    @Body() dto: CustomerAssistantQueryDto,
    @CurrentUser() user: AuthUser | null,
    @Req() req: Request,
  ) {
    return this.svc.query(dto, user, {
      ip: readClientIp(req),
      guestSessionId: readGuestSessionId(req),
    });
  }

  /** Chặt hơn `POST /appointments` (30 / 600s). */
  @RateLimit(20, 600)
  @Post('confirm')
  confirm(
    @Body() dto: CustomerAssistantConfirmDto,
    @CurrentUser() user: AuthUser | null,
    @Req() req: Request,
  ) {
    return this.svc.confirm(dto, user, { guestSessionId: readGuestSessionId(req) });
  }
}
