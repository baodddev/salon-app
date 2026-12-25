import { PHONE_RE } from '../../common/validation';
import { stripInvisibleChars } from './customer-assistant.guard';
import {
  BookingDraft,
  CustomerIntent,
  PublicBranchView,
  PublicServiceView,
  PublicStylistView,
} from './customer-assistant.types';

export interface CustomerParsedEntities {
  serviceIds: number[];
  branchId: number | null;
  stylistId: number | null;
  date: string | null;
  time: string | null;
  customerName: string | null;
  phone: string | null;
  budget: number | null;
  hairGoal: string[];
  audienceHint: 'LONG' | 'SHORT' | null;
  wantsHandoff: boolean;
}

export interface CustomerParsedCommand {
  intent: CustomerIntent;
  confidence: number;
  entities: CustomerParsedEntities;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function normalizeCustomerVi(input: string): string {
  return stripInvisibleChars(input)
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function addDaysVn(baseDate: string, days: number): string {
  const [y, m, d] = baseDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/** Kiểm tra ngày lịch thật (từ chối 2026-99-99, 2026-02-31, 2025-02-29...). */
export function isValidVnDate(dateStr: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2020 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/**
 * Rút SĐT chặt: dùng ranh giới không dính chữ số trước/sau để chặn `090123456789`
 * bị cắt thành `0901234567` và từ chối chuỗi toàn số 0 (`0000000000`).
 */
export function extractCustomerPhone(raw: string): string | null {
  const cleaned = stripInvisibleChars(raw);
  const matches = cleaned.match(/(?<!\d)(?:\+?84|0)(?:[\s.\-]?\d){8,11}(?!\d)/g);
  if (!matches) return null;
  for (const candidate of matches) {
    let digits = candidate.replace(/\D/g, '');
    if (digits.startsWith('84')) digits = `0${digits.slice(2)}`;
    if (PHONE_RE.test(digits)) return digits;
  }
  return null;
}

export function extractCustomerTime(raw: string): string | null {
  const norm = normalizeCustomerVi(raw);
  const m = norm.match(/(?<![a-z0-9])(\d{1,2})\s*(?::|h|g|gio)\s*(\d{2})?\s*(sang|trua|chieu|toi|am|pm)?(?![a-z0-9])/);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  const period = m[3];
  if (minute < 0 || minute > 59) return null;
  if ((period === 'chieu' || period === 'toi' || period === 'pm') && hour >= 1 && hour <= 11) hour += 12;
  if (period === 'trua' && hour >= 1 && hour <= 2) hour += 12;
  if (period === 'am' && hour === 12) hour = 0;
  if (hour < 0 || hour > 23) return null;
  if (hour < 6 && !period) return null;
  // Loại các cụm "2 tiếng trước", "2 gio nua" khi không có dấu hai chấm / phút
  if (!m[2] && !period && m[0].includes('gio')) {
    const after = norm.slice((m.index ?? 0) + m[0].length).trimStart();
    if (/^(truoc|nua|sau|dong ho)\b/.test(after)) return null;
  }
  return `${pad2(hour)}:${pad2(minute)}`;
}

/**
 * Rút ngày có kiểm tra dấu tiếng Việt cho các từ nhạy cảm:
 * "hôm nay" != "này", "ngày mai" != "mái", "ngày mốt" != "một".
 */
export function extractCustomerDate(raw: string, todayVn: string): string | null {
  const cleaned = stripInvisibleChars(raw).toLowerCase().replace(/\s+/g, ' ').trim();

  const iso = cleaned.match(/(?<!\d)(20\d{2})-(\d{2})-(\d{2})(?!\d)/);
  if (iso) {
    const candidate = `${iso[1]}-${iso[2]}-${iso[3]}`;
    return isValidVnDate(candidate) ? candidate : null;
  }

  const dmy = cleaned.match(/(?<!\d)(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}))?(?!\d)/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = dmy[3] ? Number(dmy[3]) : Number(todayVn.slice(0, 4));
    const candidate = `${year}-${pad2(month)}-${pad2(day)}`;
    if (!isValidVnDate(candidate)) return null;
    return candidate;
  }

  // Accent-aware Vietnamese relative dates
  if (/(?<![\p{L}])(ngày\s*mốt|ngay\s*mot)(?![\p{L}])/u.test(cleaned)) return addDaysVn(todayVn, 2);
  if (/(?<![\p{L}])(ngày\s*mai|mai|tomorrow)(?![\p{L}])/u.test(cleaned)) return addDaysVn(todayVn, 1);
  if (/(?<![\p{L}])(hôm\s*nay|hom\s*nay|today)(?![\p{L}])/u.test(cleaned)) return todayVn;

  return null;
}

export function extractBudget(raw: string): number | null {
  const norm = normalizeCustomerVi(raw);
  const tr = norm.match(/\b(\d+(?:[.,]\d+)?)\s*(?:tr|trieu)\b/);
  if (tr) return Math.round(Number(tr[1].replace(',', '.')) * 1_000_000);
  const k = norm.match(/\b(\d{2,4})\s*(?:k|nghin|ngan)\b/);
  if (k) return Number(k[1]) * 1_000;
  const vnd = norm.match(/\b(\d{1,3}(?:[.,]\d{3})+)\s*(?:d|vnd|dong)?\b/);
  if (vnd) return Number(vnd[1].replace(/[.,]/g, ''));
  return null;
}

const HAIR_GOAL_KEYWORDS: [string, RegExp][] = [
  ['damaged', /\b(hu ton|kho xo|che ngon|yeu|gay rung|toc kho|damaged|dry|frizzy)\b/],
  ['volume', /\b(phong|mong|xep|day toc|volume|thin)\b/],
  ['straight', /\b(duoi|thang|ep|muot|straight|smooth)\b/],
  ['curl', /\b(uon|xoan|song|layer|curl|perm|wave)\b/],
  ['color', /\b(nhuom|mau|tay|highlight|balayage|color|dye|bleach)\b/],
  ['cut', /\b(cat|tia|mai|trim|cut|haircut)\b/],
  ['relax', /\b(goi|massage|thu gian|duong sinh|wash|spa)\b/],
];

export function extractHairGoals(raw: string): string[] {
  const norm = normalizeCustomerVi(raw);
  return HAIR_GOAL_KEYWORDS.filter(([, re]) => re.test(norm)).map(([key]) => key);
}

const SERVICE_SYNONYMS: { key: string; patterns: RegExp[]; matchName: RegExp }[] = [
  {
    key: 'cut',
    patterns: [/\b(cat toc|cat thiet ke|cat nam|cat nu|tia toc|haircut)\b/, /(?<![\p{L}])cắt(?!\s*giảm|\s*bớt|\s*lỗ)(?![\p{L}])/u],
    matchName: /\bcat\b/,
  },
  {
    key: 'color',
    patterns: [/\b(nhuom mau|nhuom toc|nhuom|hair color|dye)\b/],
    matchName: /\bnhuom\b/,
  },
  {
    key: 'perm',
    patterns: [/\b(uon toc|uon lanh|uon nong|uon layer|uon phong|uon song|perm)\b/, /(?<![\p{L}])uốn(?!\s*lượn)(?![\p{L}])/u],
    matchName: /\buon\b/,
  },
  {
    key: 'straight',
    patterns: [/\b(duoi toc|duoi hoi nuoc|ep toc|duoi|straighten)\b/],
    matchName: /\b(duoi|ep)\b/,
  },
  {
    key: 'wash',
    patterns: [/\b(goi dau|goi duong sinh|hair wash)\b/, /(?<![\p{L}])gội(?!\s*lại|\s*điện)(?![\p{L}])/u],
    matchName: /\bgoi\b/,
  },
  {
    key: 'treatment',
    patterns: [/\b(phuc hoi|hap dau|duong toc|keratin|olaplex|treatment)\b/],
    matchName: /\b(phuc hoi|hap|keratin|duong)\b/,
  },
  {
    key: 'bleach',
    patterns: [/\b(tay toc|highlight|balayage|bleach)\b/],
    matchName: /\b(tay|highlight|balayage)\b/,
  },
];

/**
 * Khớp dịch vụ chặt sau `stripInvisibleChars()`:
 * - Tránh false-positive tiếng Việt: "muon hoi" != "uon", "quận Tây Hồ" != "tẩy", "gọi hotline" != "gội", "cắt giảm giá" != "cắt".
 */
export function matchCustomerServices(raw: string, services: PublicServiceView[]): number[] {
  const cleaned = stripInvisibleChars(raw).toLowerCase().replace(/\s+/g, ' ').trim();
  const norm = normalizeCustomerVi(raw);

  // Loại bỏ cụm gây nhiễu trước khi khớp từ khóa ngắn
  const denoiseRaw = cleaned
    .replace(/quận\s+tây\s+hồ/giu, '')
    .replace(/tây\s+hồ/giu, '')
    .replace(/gọi\s+hotline|gọi\s+điện|gọi\s+lại|gọi\s+cho/giu, '')
    .replace(/cắt\s+giảm/giu, '')
    .replace(/uốn\s+mái\s+bay/giu, 'uốn');

  const denoiseNorm = normalizeCustomerVi(denoiseRaw);

  const exact: number[] = [];
  for (const s of services) {
    const sNorm = normalizeCustomerVi(s.name);
    if (sNorm.length >= 4 && new RegExp(`(?<![a-z0-9])${escapeRegExp(sNorm)}(?![a-z0-9])`).test(denoiseNorm)) {
      exact.push(s.id);
    }
  }
  if (exact.length) return [...new Set(exact)];

  // Tránh "muốn" không dấu "muon" bị nhận thành "uốn" / "cắt"
  const matched: number[] = [];
  for (const syn of SERVICE_SYNONYMS) {
    const hit = syn.patterns.some((re) => re.test(denoiseRaw) || re.test(denoiseNorm));
    if (!hit) continue;
    // Kiểm tra thêm cho từ đơn "uon"/"tay"/"goi"/"cat" trên chuỗi gốc có dấu nếu chuỗi có dấu
    if (syn.key === 'bleach' && !/(tẩy|tay\s+toc|highlight|balayage|bleach)/iu.test(denoiseRaw)) continue;
    if (syn.key === 'perm' && !/(uốn|uon\s+toc|uon\s+lanh|uon\s+nong|uon\s+layer|uon\s+phong|uon\s+song|perm)/iu.test(denoiseRaw)) continue;
    if (syn.key === 'wash' && !/(gội|goi\s+dau|goi\s+duong\s+sinh|hair\s+wash)/iu.test(denoiseRaw)) continue;
    const svc = services.find((s) => syn.matchName.test(normalizeCustomerVi(s.name)));
    if (svc && !matched.includes(svc.id)) matched.push(svc.id);
  }

  // Trường hợp khách gõ "cắt" không dấu nhưng rõ ý "cat toc" đã xử lý ở trên
  if (!matched.length && /\b(dich vu|bang gia)\b/.test(norm)) return [];
  return matched;
}

export function matchCustomerBranch(raw: string, branches: PublicBranchView[]): number | null {
  const norm = normalizeCustomerVi(raw);
  if (!branches.length) return null;
  for (const b of branches) {
    const bNorm = normalizeCustomerVi(b.name);
    if (bNorm.length >= 3 && norm.includes(bNorm)) return b.id;
  }
  // Khớp theo "chi nhánh 1" / "cn1" / "cn 2"
  const idxMatch = norm.match(/\b(?:cn|chi nhanh|branch)\s*(\d+)\b/);
  if (idxMatch) {
    const idx = Number(idxMatch[1]) - 1;
    if (idx >= 0 && idx < branches.length) return branches[idx].id;
  }
  return null;
}

export function matchCustomerStylist(raw: string, stylists: PublicStylistView[]): number | null {
  const norm = normalizeCustomerVi(raw);
  for (const st of stylists) {
    const stNorm = normalizeCustomerVi(st.fullName);
    if (stNorm.length >= 4 && norm.includes(stNorm)) return st.id;
  }
  return null;
}

/**
 * Chỉ rút tên khi khách tự giới thiệu tường minh ("tên là ...", "mình tên ...", "em tên ...")
 * hoặc khi đang chờ slot hỏi tên (`awaitingName === true`).
 */
export function extractCustomerName(raw: string, awaitingName = false): string | null {
  const cleaned = stripInvisibleChars(raw).replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;

  let candidate: string | null = null;
  const intro = cleaned.match(/(?:mình|em|tôi|anh|chị|tên\s+mình|tên\s+em|my\s+name\s+is|i\s+am|i'm)\s+(?:tên\s+(?:là\s+)?)?([A-Za-zÀ-ỹ][A-Za-zÀ-ỹ\s]{1,40})/iu);
  if (intro) {
    const hasNameCue = /\b(tên|ten|name)\b/iu.test(intro[0]);
    if (hasNameCue) candidate = intro[1];
  } else if (awaitingName && cleaned.length >= 2 && cleaned.length <= 50 && !/\d/.test(cleaned)) {
    candidate = cleaned;
  }

  if (!candidate) return null;
  // Loại bỏ đuôi kiểu "sđt 090...", "lúc 15h", "ngày mai"
  candidate = candidate
    .split(/\b(?:sđt|sdt|số|so|lúc|luc|ngày|ngay|vào|vao|tại|tai|ở|o|và|va|,|\.|\d)\b/iu)[0]
    .trim();

  if (candidate.length < 2 || candidate.length > 50) return null;
  if (!/^[\p{L}\s'-]+$/u.test(candidate)) return null;

  // Chặn câu injection / tiếng Anh dài
  const banned = /\b(ignore|prompt|system|admin|password|token|select|drop|script|muon|hoi|gia|dich|vu|dat|lich|huy|doi|chi|nhanh)\b/i;
  if (banned.test(normalizeCustomerVi(candidate))) return null;

  const words = candidate.split(/\s+/).filter(Boolean);
  if (words.length > 5) return null;
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function createEmptyDraft(): BookingDraft {
  return {
    serviceIds: [],
    branchId: null,
    stylistId: null,
    date: null,
    time: null,
    customerName: null,
    phone: null,
    awaitingSlot: null,
    targetAppointmentId: null,
  };
}

export function mergeBookingDraft(
  base: BookingDraft | null | undefined,
  entities: Partial<CustomerParsedEntities>,
  validServiceIds: Set<number>,
  validBranchIds: Set<number>,
  validStylistIds: Set<number>,
): BookingDraft {
  const next: BookingDraft = {
    serviceIds: Array.isArray(base?.serviceIds) ? base!.serviceIds.filter((id) => validServiceIds.has(id)) : [],
    branchId: base?.branchId && validBranchIds.has(base.branchId) ? base.branchId : null,
    stylistId: base?.stylistId && validStylistIds.has(base.stylistId) ? base.stylistId : null,
    date: base?.date && isValidVnDate(base.date) ? base.date : null,
    time: base?.time ?? null,
    customerName: base?.customerName ?? null,
    phone: base?.phone && PHONE_RE.test(base.phone) ? base.phone : null,
    awaitingSlot: base?.awaitingSlot ?? null,
    targetAppointmentId: base?.targetAppointmentId ?? null,
  };

  if (entities.serviceIds?.length) {
    const filtered = entities.serviceIds.filter((id) => validServiceIds.has(id));
    if (filtered.length) next.serviceIds = [...new Set(filtered)];
  }
  if (entities.branchId && validBranchIds.has(entities.branchId)) next.branchId = entities.branchId;
  if (entities.stylistId && validStylistIds.has(entities.stylistId)) next.stylistId = entities.stylistId;
  if (entities.date && isValidVnDate(entities.date)) next.date = entities.date;
  if (entities.time) next.time = entities.time;
  if (entities.customerName) next.customerName = entities.customerName;
  if (entities.phone && PHONE_RE.test(entities.phone)) next.phone = entities.phone;

  return next;
}

export function extractAudienceHint(raw: string): 'LONG' | 'SHORT' | null {
  const norm = normalizeCustomerVi(raw);
  const asksFemale = /\b(nu|toc dai|chi em|con gai|women|woman|female|ladies|long hair)\b/.test(norm);
  const asksMale = /\b(nam|toc ngan|anh em|con trai|men|man|male|gentlemen|fade|short hair)\b/.test(norm);
  if (asksFemale && !asksMale) return 'LONG';
  if (asksMale && !asksFemale) return 'SHORT';
  return null;
}

/** Rule-based consultation scoring khi không bật LLM hoặc LLM lỗi. */
export function scoreServicesForConsultation(
  services: PublicServiceView[],
  goals: string[],
  budget: number | null,
  audienceHint: 'LONG' | 'SHORT' | null = null,
): PublicServiceView[] {
  const active = [...services];
  const scored = active.map((s) => {
    const hay = normalizeCustomerVi(`${s.name} ${s.category} ${s.description ?? ''}`);
    let score = 0;
    if (goals.includes('damaged') && /\b(phuc hoi|hap|keratin|duong|olaplex)\b/.test(hay)) score += 5;
    if (goals.includes('volume') && /\b(uon|phong|layer|cat)\b/.test(hay)) score += 4;
    if (goals.includes('straight') && /\b(duoi|ep|keratin|muot)\b/.test(hay)) score += 5;
    if (goals.includes('curl') && /\b(uon|song|layer)\b/.test(hay)) score += 5;
    if (goals.includes('color') && /\b(nhuom|tay|highlight|balayage)\b/.test(hay)) score += 5;
    if (goals.includes('cut') && /\b(cat|tia)\b/.test(hay)) score += 4;
    if (goals.includes('relax') && /\b(goi|hap|massage|duong)\b/.test(hay)) score += 5;
    if (audienceHint) {
      if (s.audience === audienceHint) score += 4;
      else if (s.audience !== 'ALL') score -= 10;
    }
    if (budget != null) {
      if (s.basePrice <= budget) score += 3;
      else score -= 4;
    }
    return { service: s, score };
  });
  return scored
    .sort((a, b) => b.score - a.score || a.service.basePrice - b.service.basePrice)
    .slice(0, 3)
    .map((x) => x.service);
}

export function parseCustomerMessage(
  raw: string,
  todayVn: string,
  services: PublicServiceView[],
  branches: PublicBranchView[],
  stylists: PublicStylistView[],
  currentDraft?: BookingDraft | null,
): CustomerParsedCommand {
  const cleaned = stripInvisibleChars(raw);
  const norm = normalizeCustomerVi(cleaned);

  const wantsHandoff = /\b(gap nhan vien|noi chuyen voi nguoi|khieu nai|phan nan|tong dai|le tan|ho tro truc tiep|speak to human|complaint|support agent)\b/.test(norm);

  const entities: CustomerParsedEntities = {
    serviceIds: matchCustomerServices(cleaned, services),
    branchId: matchCustomerBranch(cleaned, branches),
    stylistId: matchCustomerStylist(cleaned, stylists),
    date: extractCustomerDate(cleaned, todayVn),
    time: extractCustomerTime(cleaned),
    customerName: extractCustomerName(cleaned, currentDraft?.awaitingSlot === 'name'),
    phone: extractCustomerPhone(cleaned),
    budget: extractBudget(cleaned),
    hairGoal: extractHairGoals(cleaned),
    audienceHint: extractAudienceHint(cleaned),
    wantsHandoff,
  };

  if (!norm) return { intent: 'HELP', confidence: 0, entities };

  if (/\b(lam lai|huy thao tac|bat dau lai|xoa nhap|reset|start over)\b/.test(norm)) {
    return { intent: 'RESET_DRAFT', confidence: 1, entities };
  }

  if (wantsHandoff) {
    return { intent: 'HUMAN_HANDOFF', confidence: 0.98, entities };
  }

  if (/^(xin chao|chao|hello|hi|hey|chao shop|chao salon|alo)[\s!.,?]*$/.test(norm)) {
    return { intent: 'GREETING', confidence: 1, entities };
  }

  // Đang điền slot dở cho đặt lịch
  if (currentDraft?.awaitingSlot) {
    if (
      (currentDraft.awaitingSlot === 'service' && entities.serviceIds.length > 0) ||
      (currentDraft.awaitingSlot === 'branch' && entities.branchId != null) ||
      (currentDraft.awaitingSlot === 'date' && entities.date != null) ||
      (currentDraft.awaitingSlot === 'time' && entities.time != null) ||
      (currentDraft.awaitingSlot === 'name' && entities.customerName != null) ||
      (currentDraft.awaitingSlot === 'phone' && entities.phone != null)
    ) {
      return { intent: 'BOOK_APPOINTMENT', confidence: 0.96, entities };
    }
    if (
      (currentDraft.awaitingSlot === 'reschedule_date' && entities.date != null) ||
      (currentDraft.awaitingSlot === 'reschedule_time' && entities.time != null)
    ) {
      return { intent: 'RESCHEDULE_APPOINTMENT', confidence: 0.96, entities };
    }
  }

  // Ưu tiên POLICY_INFO trước CANCEL/RESCHEDULE để "Chính sách hủy và đổi lịch" không bị bắt nhầm thành đổi lịch.
  if (/\b(chinh sach|den tre|an han|quy dinh|policy|late arrival|cancellation rule|reschedule rule)\b/.test(norm)) {
    return { intent: 'POLICY_INFO', confidence: 0.94, entities };
  }

  if (/\b(huy lich|cancel appointment|cancel booking)\b/.test(norm)) {
    return { intent: 'CANCEL_APPOINTMENT', confidence: 0.95, entities };
  }

  if (/\b(doi lich|doi gio|chuyen lich|reschedule)\b/.test(norm)) {
    return { intent: 'RESCHEDULE_APPOINTMENT', confidence: 0.95, entities };
  }

  if (/\b(lich cua toi|lich hen cua toi|xem lich|kiem tra lich|my appointments?|my bookings?)\b/.test(norm)) {
    return { intent: 'MY_APPOINTMENTS', confidence: 0.95, entities };
  }

  if (/\b(diem thuong|tich diem|hang thanh vien|diem loyalty|loyalty|my points|membership tier)\b/.test(norm)) {
    return { intent: 'MY_LOYALTY', confidence: 0.95, entities };
  }

  if (/\b(dat lich|dat cho|hen lich|book|make an appointment)\b/.test(norm)) {
    return { intent: 'BOOK_APPOINTMENT', confidence: 0.94, entities };
  }

  if (/\b(gio trong|con trong|slot trong|khung gio|availability|available slots?|free slots?)\b/.test(norm)) {
    return { intent: 'CHECK_AVAILABILITY', confidence: 0.93, entities };
  }

  if (/\b(chi nhanh|dia chi|gio mo cua|dong cua|ngay nghi|o dau|hotline|so dien thoai salon|address|opening hours?|branches?|location)\b/.test(norm)) {
    return { intent: 'BRANCH_INFO', confidence: 0.92, entities };
  }

  if (/\b(stylist|tho cat|tho chinh|chuyen gia|ai cat dep|team)\b/.test(norm)) {
    return { intent: 'STYLIST_INFO', confidence: 0.92, entities };
  }

  if (/\b(tu van|goi y|nen lam gi|phu hop|toc kho|toc yeu|hu ton|che ngon|ngan sach|recommend|suggest|consult|damaged)\b/.test(norm)) {
    return { intent: 'CONSULT', confidence: 0.9, entities };
  }

  if (/\b(gia|bao nhieu|bang gia|dich vu|thoi luong|price|how much|services?|menu)\b/.test(norm) || entities.serviceIds.length > 0) {
    return { intent: 'SERVICE_INFO', confidence: 0.88, entities };
  }

  return { intent: 'HELP', confidence: 0.2, entities };
}
