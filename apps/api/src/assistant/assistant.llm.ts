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

export function isLlmConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.GEMINI_API_KEY || env.OPENAI_API_KEY || env.AI_API_KEY);
}

/**
 * Fallback tùy chọn khi biến môi trường có key LLM và bộ phân tích cục bộ không chắc chắn.
 * Không thêm package nặng, giới hạn timeout 6 giây để không bao giờ làm chậm quầy lễ tân.
 */
export async function classifyWithLlm(
  message: string,
  todayVn: string,
  services: ServiceOption[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<ParsedCommand | null> {
  const geminiKey = env.GEMINI_API_KEY;
  const openAiKey = env.OPENAI_API_KEY || env.AI_API_KEY;
  if (!geminiKey && !openAiKey) return null;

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

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    let rawText = '';
    if (geminiKey) {
      const model = env.GEMINI_MODEL || 'gemini-2.5-flash';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0, responseMimeType: 'application/json' },
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    } else if (openAiKey) {
      const baseUrl = (env.OPENAI_BASE_URL || env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
      const model = env.OPENAI_MODEL || env.AI_MODEL || 'gpt-4o-mini';
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${openAiKey}` },
        signal: ctrl.signal,
        body: JSON.stringify({
          model,
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [{ role: 'user', content: prompt }],
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      rawText = data?.choices?.[0]?.message?.content ?? '';
    }

    const match = rawText.match(/\{[\s\S]*\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]);
    const intent: AssistantIntent = ALLOWED_INTENTS.includes(parsed.intent) ? parsed.intent : 'HELP';
    return {
      intent,
      confidence: intent === 'HELP' ? 0.3 : 0.85,
      entities: {
        phone: typeof parsed.phone === 'string' && /^0\d{9,10}$/.test(parsed.phone) ? parsed.phone : base.entities.phone,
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
  } catch (err) {
    logger.debug(`LLM fallback skipped: ${(err as Error).message}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
