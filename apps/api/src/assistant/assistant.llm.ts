import { Logger } from '@nestjs/common';
import { AssistantIntent, ParsedCommand, ServiceOption, parseCommand } from './assistant.engine';

const ALLOWED_INTENTS: AssistantIntent[] = [
  'REVENUE_TODAY',
  'LOW_STOCK',
  'FREE_CHAIRS',
  'PENDING_LEAVES',
  'TODAY_APPOINTMENTS',
  'ACTIVE_SESSIONS',
  'WALKIN_QUEUE',
  'MY_DAY',
  'MY_COMMISSION',
  'FIND_CUSTOMER',
  'CHECK_IN',
  'BOOK_APPOINTMENT',
  'HELP',
];

const logger = new Logger('AssistantLlm');

export interface LlmConfig {
  provider: 'openkodo' | 'openai' | 'gemini';
  apiKey: string;
  baseUrl?: string;
  model: string;
}

export interface LlmCallOptions {
  system?: string;
  prompt: string;
  maxOutputTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  jsonMode?: boolean;
  env?: NodeJS.ProcessEnv;
}

export interface LlmStreamOptions extends LlmCallOptions {
  onDelta: (text: string) => void;
}

/** Xác định provider LLM ưu tiên: OpenKodo -> OpenAI-compatible -> Gemini. */
export function resolveLlmConfig(env: NodeJS.ProcessEnv = process.env): LlmConfig | null {
  const openKodoKey = env.OPENKODO_API_KEY?.trim();
  if (openKodoKey) {
    return {
      provider: 'openkodo',
      apiKey: openKodoKey,
      baseUrl: (env.OPENKODO_BASE_URL || 'https://api.openkodo.ai/v1').replace(/\/$/, ''),
      model: env.OPENKODO_MODEL || env.LLM_MODEL || 'deepseek-v4.1-flash-1214',
    };
  }
  const openAiKey = (env.OPENAI_API_KEY || env.AI_API_KEY)?.trim();
  if (openAiKey) {
    return {
      provider: 'openai',
      apiKey: openAiKey,
      baseUrl: (env.OPENAI_BASE_URL || env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
      model: env.OPENAI_MODEL || env.AI_MODEL || env.LLM_MODEL || 'gpt-4o-mini',
    };
  }
  const geminiKey = env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    return {
      provider: 'gemini',
      apiKey: geminiKey,
      model: env.GEMINI_MODEL || env.LLM_MODEL || 'gemini-2.5-flash',
    };
  }
  return null;
}

export function isLlmConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return resolveLlmConfig(env) !== null;
}

function combineSignals(outer?: AbortSignal, timeoutMs = 10_000): { signal: AbortSignal; cleanup: () => void } {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error('LLM timeout')), timeoutMs);
  timer.unref?.();
  const onOuterAbort = () => ctrl.abort(outer?.reason);
  if (outer) {
    if (outer.aborted) ctrl.abort(outer.reason);
    else outer.addEventListener('abort', onOuterAbort, { once: true });
  }
  const cleanup = () => {
    clearTimeout(timer);
    if (outer) outer.removeEventListener('abort', onOuterAbort);
  };
  return { signal: ctrl.signal, cleanup };
}

/**
 * Gọi LLM trả về text (hoặc JSON khi jsonMode = true).
 * - Gemini gửi API key qua header `x-goog-api-key` (không đặt ?key= trên URL).
 * - Khóa cứng maxOutputTokens để tránh đốt token / DoS.
 * - Hỗ trợ hủy qua AbortSignal + timeout.
 */
export async function callLlmText(opts: LlmCallOptions): Promise<string | null> {
  const cfg = resolveLlmConfig(opts.env);
  if (!cfg) return null;

  const maxTokens = Math.min(Math.max(opts.maxOutputTokens ?? 450, 32), 1024);
  const temperature = opts.temperature ?? 0;
  const { signal, cleanup } = combineSignals(opts.signal, opts.timeoutMs ?? 12_000);

  try {
    if (cfg.provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`;
      const body: Record<string, unknown> = {
        contents: [{ role: 'user', parts: [{ text: opts.prompt }] }],
        generationConfig: {
          temperature,
          maxOutputTokens: maxTokens,
          ...(opts.jsonMode ? { responseMimeType: 'application/json' } : {}),
        },
      };
      if (opts.system) {
        body.systemInstruction = { parts: [{ text: opts.system }] };
      }
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': cfg.apiKey,
        },
        signal,
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        logger.debug(`Gemini HTTP ${res.status}`);
        return null;
      }
      const data = await res.json();
      return typeof data?.candidates?.[0]?.content?.parts?.[0]?.text === 'string'
        ? data.candidates[0].content.parts[0].text
        : null;
    }

    const messages: { role: 'system' | 'user'; content: string }[] = [];
    if (opts.system) messages.push({ role: 'system', content: opts.system });
    messages.push({ role: 'user', content: opts.prompt });

    const payload: Record<string, unknown> = {
      model: cfg.model,
      temperature,
      max_tokens: maxTokens,
      messages,
    };
    if (opts.jsonMode) payload.response_format = { type: 'json_object' };

    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      signal,
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      logger.debug(`${cfg.provider} HTTP ${res.status}`);
      return null;
    }
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    return typeof content === 'string' ? content : null;
  } catch (err) {
    logger.debug(`LLM call skipped: ${(err as Error).message}`);
    return null;
  } finally {
    cleanup();
  }
}

/** Gọi LLM chế độ JSON và parse an toàn (tự bóc markdown code fence nếu provider trả về). */
export async function callLlmJson<T = unknown>(opts: Omit<LlmCallOptions, 'jsonMode'>): Promise<T | null> {
  const raw = await callLlmText({ ...opts, jsonMode: true });
  if (!raw) return null;
  const trimmed = raw.trim();
  const unwrapped = trimmed.startsWith('```')
    ? trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
    : trimmed;
  if (!unwrapped.startsWith('{') || !unwrapped.endsWith('}')) return null;
  try {
    return JSON.parse(unwrapped) as T;
  } catch {
    return null;
  }
}

/** Gọi LLM dạng streaming SSE, hỗ trợ cả OpenAI-compatible (OpenKodo/OpenAI) và Gemini. */
export async function callLlmStream(opts: LlmStreamOptions): Promise<string | null> {
  const cfg = resolveLlmConfig(opts.env);
  if (!cfg) return null;

  const maxTokens = Math.min(Math.max(opts.maxOutputTokens ?? 450, 32), 1024);
  const temperature = opts.temperature ?? 0.3;
  const { signal, cleanup } = combineSignals(opts.signal, opts.timeoutMs ?? 15_000);
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let full = '';

  const consumeSseLines = (chunk: string, parseLine: (data: string) => string | null) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      const piece = parseLine(payload);
      if (piece) {
        full += piece;
        opts.onDelta(piece);
      }
    }
  };

  try {
    if (cfg.provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:streamGenerateContent?alt=sse`;
      const body: Record<string, unknown> = {
        contents: [{ role: 'user', parts: [{ text: opts.prompt }] }],
        generationConfig: { temperature, maxOutputTokens: maxTokens },
      };
      if (opts.system) body.systemInstruction = { parts: [{ text: opts.system }] };

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': cfg.apiKey,
        },
        signal,
        body: JSON.stringify(body),
      });
      if (!res.ok || !res.body) return null;
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        consumeSseLines(decoder.decode(value, { stream: true }), (data) => {
          try {
            const obj = JSON.parse(data);
            const parts = obj?.candidates?.[0]?.content?.parts;
            if (!Array.isArray(parts)) return null;
            return parts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('') || null;
          } catch {
            return null;
          }
        });
      }
      consumeSseLines(decoder.decode() + '\n', (data) => {
        try {
          const obj = JSON.parse(data);
          return obj?.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
        } catch {
          return null;
        }
      });
      return full || null;
    }

    const messages: { role: 'system' | 'user'; content: string }[] = [];
    if (opts.system) messages.push({ role: 'system', content: opts.system });
    messages.push({ role: 'user', content: opts.prompt });

    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      signal,
      body: JSON.stringify({
        model: cfg.model,
        temperature,
        max_tokens: maxTokens,
        stream: true,
        messages,
      }),
    });
    if (!res.ok || !res.body) {
      logger.debug(`${cfg.provider} stream HTTP ${res.status}`);
      return null;
    }
    const reader = res.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      consumeSseLines(decoder.decode(value, { stream: true }), (data) => {
        try {
          const obj = JSON.parse(data);
          const text = obj?.choices?.[0]?.delta?.content;
          return typeof text === 'string' ? text : null;
        } catch {
          return null;
        }
      });
    }
    consumeSseLines(decoder.decode() + '\n', (data) => {
      try {
        const obj = JSON.parse(data);
        const text = obj?.choices?.[0]?.delta?.content;
        return typeof text === 'string' ? text : null;
      } catch {
        return null;
      }
    });
    return full || null;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      logger.debug('LLM stream aborted');
      return null;
    }
    logger.debug(`LLM stream skipped: ${(err as Error).message}`);
    return null;
  } finally {
    cleanup();
  }
}

/**
 * Fallback tùy chọn khi biến môi trường có key LLM và bộ phân tích cục bộ không chắc chắn (web-staff).
 * Giữ nguyên chữ ký cũ cho `AssistantModule`.
 */
export async function classifyWithLlm(
  message: string,
  todayVn: string,
  services: ServiceOption[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<ParsedCommand | null> {
  if (!isLlmConfigured(env)) return null;

  const base = parseCommand(message, todayVn, services);
  const serviceHint = services.slice(0, 30).map((s) => `${s.id}:${s.name}`).join(', ');
  const prompt = [
    'Phân loại yêu cầu nhân viên salon tóc thành JSON duy nhất.',
    `Ngày hôm nay (VN): ${todayVn}.`,
    `Danh sách dịch vụ (id:name): ${serviceHint || 'không có'}.`,
    `Intent hợp lệ: ${ALLOWED_INTENTS.join(', ')}.`,
    'Chỉ trả về JSON hợp lệ dạng:',
    '{"intent":"...","phone":null,"time":"HH:mm hoặc null","date":"YYYY-MM-DD hoặc null","stylistCode":null,"chairCode":null,"customerName":null,"query":null,"serviceIds":[]}',
    `Câu lệnh: ${message}`,
  ].join('\n');

  const parsed = await callLlmJson<Record<string, any>>({
    prompt,
    maxOutputTokens: 256,
    temperature: 0,
    timeoutMs: 6000,
    env,
  });
  if (!parsed || typeof parsed !== 'object') return null;

  const intent: AssistantIntent = ALLOWED_INTENTS.includes(parsed.intent) ? parsed.intent : 'HELP';
  return {
    intent,
    confidence: intent === 'HELP' ? 0.3 : 0.85,
    entities: {
      phone: typeof parsed.phone === 'string' && /^(?!0+$)0\d{9,10}$/.test(parsed.phone) ? parsed.phone : base.entities.phone,
      time: typeof parsed.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(parsed.time) ? parsed.time : base.entities.time,
      date: typeof parsed.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parsed.date : base.entities.date,
      dateRange: base.entities.dateRange,
      stylistCode: typeof parsed.stylistCode === 'string' ? parsed.stylistCode : base.entities.stylistCode,
      chairCode: typeof parsed.chairCode === 'string' ? parsed.chairCode : base.entities.chairCode,
      customerName: typeof parsed.customerName === 'string' ? parsed.customerName : base.entities.customerName,
      month: base.entities.month,
      query: typeof parsed.query === 'string' ? parsed.query : base.entities.query,
      serviceIds: Array.isArray(parsed.serviceIds) && parsed.serviceIds.length
        ? parsed.serviceIds.map(Number).filter((id: number) => services.some((s) => s.id === id))
        : base.entities.serviceIds,
    },
  };
}
