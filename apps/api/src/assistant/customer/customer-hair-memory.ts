import type { HairFormulaRecord } from '../../customers/hair-formula.entity';
import type { ChatLanguage, CustomerCard } from './customer-assistant.types';

export interface CustomerHairMemorySummary {
  textForPrompt: string;
  card: CustomerCard;
}

/**
 * Chuyển các hồ sơ công thức tóc gần nhất của khách đang đăng nhập thành ngữ cảnh tư vấn cá nhân hóa.
 * Không trả mã nội bộ / thông tin nhân sự nhạy cảm ra ngoài.
 */
export function buildHairMemorySummary(
  records: Pick<
    HairFormulaRecord,
    'recordedAt' | 'hairLength' | 'hairThickness' | 'baseLevel' | 'bleachCount' | 'targetShade' | 'allergyNote' | 'nextTouchUpWeeks'
  >[],
  lang: ChatLanguage,
): CustomerHairMemorySummary | null {
  if (!records.length) return null;
  const latest = records[0];
  const dateStr = new Date(latest.recordedAt).toISOString().slice(0, 10);
  const parts: string[] = [];
  if (latest.targetShade) parts.push(`${lang === 'en' ? 'Last shade' : 'Màu gần nhất'}: ${latest.targetShade}`);
  if (latest.baseLevel) parts.push(`${lang === 'en' ? 'Base level' : 'Nền tóc'}: ${latest.baseLevel}`);
  if (latest.bleachCount > 0) parts.push(`${lang === 'en' ? 'Bleached' : 'Đã tẩy'}: ${latest.bleachCount} ${lang === 'en' ? 'time(s)' : 'lần'}`);
  if (latest.allergyNote) parts.push(`${lang === 'en' ? 'Allergy warning' : 'Lưu ý dị ứng'}: ${latest.allergyNote}`);
  if (latest.nextTouchUpWeeks) parts.push(`${lang === 'en' ? 'Touch-up cycle' : 'Chu kỳ dặm chân'}: ${latest.nextTouchUpWeeks} ${lang === 'en' ? 'weeks' : 'tuần'}`);

  const textForPrompt =
    lang === 'en'
      ? `Customer hair history (latest ${dateStr}, length=${latest.hairLength}, thickness=${latest.hairThickness}): ${parts.join('; ') || 'recorded'}.`
      : `Lịch sử tóc của khách (lần gần nhất ${dateStr}, dài=${latest.hairLength}, dày=${latest.hairThickness}): ${parts.join('; ') || 'đã ghi nhận'}.`;

  const rows: CustomerCard['rows'] = [
    { label: lang === 'en' ? 'Last Visit' : 'Lần làm gần nhất', value: dateStr, tone: 'info' },
    { label: lang === 'en' ? 'Hair Profile' : 'Chất & độ dài tóc', value: `${latest.hairLength} · ${latest.hairThickness}` },
  ];
  if (latest.targetShade) rows.push({ label: lang === 'en' ? 'Shade / Style' : 'Màu gần nhất', value: latest.targetShade, tone: 'ok' });
  if (latest.bleachCount > 0) rows.push({ label: lang === 'en' ? 'Bleach History' : 'Số lần tẩy', value: `${latest.bleachCount}`, tone: 'warn' });
  if (latest.allergyNote) rows.push({ label: lang === 'en' ? 'Sensitivity' : 'Lưu ý da đầu', value: latest.allergyNote, tone: 'bad' });

  return {
    textForPrompt,
    card: {
      title: lang === 'en' ? 'Your Hair Profile' : 'Hồ sơ tóc của bạn',
      rows,
    },
  };
}
