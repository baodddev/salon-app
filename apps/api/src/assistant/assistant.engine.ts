/**
 * Bộ phân tích lệnh tiếng Việt thuần (không phụ thuộc DB / mạng).
 * Mục tiêu: xử lý tức thì (<5ms) các thao tác nóng tại quầy để nhanh hơn bấm form.
 */

export type AssistantIntent =
  | 'REVENUE_TODAY'
  | 'LOW_STOCK'
  | 'STOCK_FORECAST'
  | 'ANOMALY_ALERTS'
  | 'FREE_CHAIRS'
  | 'PENDING_LEAVES'
  | 'TODAY_APPOINTMENTS'
  | 'ACTIVE_SESSIONS'
  | 'WALKIN_QUEUE'
  | 'MY_DAY'
  | 'MY_COMMISSION'
  | 'FIND_CUSTOMER'
  | 'CHECK_IN'
  | 'BOOK_APPOINTMENT'
  | 'HELP';

export interface DateRange {
  from: string;
  to: string;
  label: string;
}

export interface ParsedEntities {
  phone: string | null;
  time: string | null;
  date: string | null;
  dateRange: DateRange | null;
  stylistCode: string | null;
  chairCode: string | null;
  customerName: string | null;
  month: string | null;
  query: string | null;
  serviceIds: number[];
}

export interface ParsedCommand {
  intent: AssistantIntent;
  confidence: number;
  entities: ParsedEntities;
}

export interface ServiceOption {
  id: number;
  name: string;
  code?: string;
  category?: string;
}

export function normalizeVi(input: string): string {
  return input
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function addDaysVn(baseDate: string, days: number): string {
  const [y, m, d] = baseDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function extractPhone(text: string): string | null {
  const m = text.match(/(?:\+?84|0)(?:[\s.-]?\d){8,10}\b/);
  if (!m) return null;
  let digits = m[0].replace(/\D/g, '');
  if (digits.startsWith('84') && digits.length >= 10) digits = '0' + digits.slice(2);
  if (/^0\d{9,10}$/.test(digits)) return digits;
  return null;
}

export function extractTime(text: string): string | null {
  const norm = normalizeVi(text);
  // 15:30, 9:00, 15h30, 9h, 3h chieu, 10 gio 30
  const m = norm.match(/\b(\d{1,2})\s*(?::|h|g|gio)\s*(\d{2})?\s*(sang|trua|chieu|toi)?\b/);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  const period = m[3];
  if (minute < 0 || minute > 59) return null;
  if ((period === 'chieu' || period === 'toi') && hour >= 1 && hour <= 11) hour += 12;
  if (period === 'trua' && hour >= 1 && hour <= 2) hour += 12;
  if (hour < 0 || hour > 23) return null;
  // Loại các số vô nghĩa dạng "2h" nếu không rõ ràng khi đang nói "2 giờ trước", chỉ chấp nhận khung giờ salon hợp lý 6..23
  if (hour < 6 && !period) return null;
  return `${pad2(hour)}:${pad2(minute)}`;
}

export function extractDate(text: string, todayVn: string): string | null {
  const norm = normalizeVi(text);
  const iso = norm.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = norm.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}))?\b/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = dmy[3] ? Number(dmy[3]) : Number(todayVn.slice(0, 4));
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }
  if (/\bngay mot\b|\bmot\b/.test(norm)) return addDaysVn(todayVn, 2);
  if (/\bngay mai\b|\bmai\b/.test(norm)) return addDaysVn(todayVn, 1);
  if (/\bhom nay\b|\bnay\b/.test(norm)) return todayVn;
  if (/\bhom qua\b/.test(norm)) return addDaysVn(todayVn, -1);
  return null;
}

function monthRange(ym: string, label: string): DateRange {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${y}-${pad2(m)}-01`, to: `${y}-${pad2(m)}-${pad2(last)}`, label };
}

function weekStartVn(baseDate: string): string {
  const [y, m, d] = baseDate.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
  const offset = dow === 0 ? -6 : 1 - dow; // Thứ Hai đầu tuần
  return addDaysVn(baseDate, offset);
}

export function extractDateRange(text: string, todayVn: string): DateRange | null {
  const norm = normalizeVi(text);

  // Khoảng N ngày qua / gần đây / gần nhất
  const nDays = norm.match(/\b(\d{1,2})\s*ngay\s*(?:qua|gan nhat|gan day|vua qua)\b/);
  if (nDays) {
    const count = Math.max(1, Math.min(90, Number(nDays[1])));
    return { from: addDaysVn(todayVn, -(count - 1)), to: todayVn, label: `${count} ngày qua` };
  }

  if (/\btuan truoc\b|\btuan roi\b|\btuan vua qua\b|\btuan vua roi\b/.test(norm)) {
    const thisMon = weekStartVn(todayVn);
    const from = addDaysVn(thisMon, -7);
    const to = addDaysVn(thisMon, -1);
    return { from, to, label: 'tuần trước' };
  }
  if (/\btuan nay\b/.test(norm)) {
    return { from: weekStartVn(todayVn), to: todayVn, label: 'tuần này' };
  }

  if (/\bthang truoc\b|\bthang roi\b|\bthang vua qua\b|\bthang vua roi\b/.test(norm)) {
    const [y, m] = todayVn.slice(0, 7).split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 2, 1));
    const ym = `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}`;
    return monthRange(ym, 'tháng trước');
  }
  if (/\bthang nay\b/.test(norm)) {
    return { from: `${todayVn.slice(0, 7)}-01`, to: todayVn, label: 'tháng này' };
  }

  const ym = norm.match(/\b(20\d{2})-(0[1-9]|1[0-2])\b/);
  if (ym && !norm.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/)) {
    return monthRange(`${ym[1]}-${ym[2]}`, `tháng ${Number(ym[2])}/${ym[1]}`);
  }
  const th = norm.match(/\bthang\s*(\d{1,2})(?:\s*(?:nam|\/)\s*(20\d{2}))?\b/);
  if (th) {
    const m = Number(th[1]);
    const y = th[2] ? Number(th[2]) : Number(todayVn.slice(0, 4));
    if (m >= 1 && m <= 12) return monthRange(`${y}-${pad2(m)}`, `tháng ${m}/${y}`);
  }

  const specific = extractDate(text, todayVn);
  if (specific) {
    const label = specific === todayVn
      ? 'hôm nay'
      : specific === addDaysVn(todayVn, -1)
        ? 'hôm qua'
        : `ngày ${specific}`;
    return { from: specific, to: specific, label };
  }

  return null;
}

export function extractMonth(text: string, todayVn: string): string | null {
  const norm = normalizeVi(text);
  const ym = norm.match(/\b(20\d{2})-(0[1-9]|1[0-2])\b/);
  if (ym) return `${ym[1]}-${ym[2]}`;
  const th = norm.match(/\bthang\s*(\d{1,2})(?:\s*(?:nam|\/)\s*(20\d{2}))?\b/);
  if (th) {
    const m = Number(th[1]);
    const y = th[2] ? Number(th[2]) : Number(todayVn.slice(0, 4));
    if (m >= 1 && m <= 12) return `${y}-${pad2(m)}`;
  }
  if (/\bthang truoc\b/.test(norm)) {
    const [y, m] = todayVn.slice(0, 7).split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 2, 1));
    return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}`;
  }
  return todayVn.slice(0, 7);
}

export function extractStylistCode(text: string): string | null {
  const m = text.match(/\b(ST|TP)[\s-]?0*(\d{1,3})\b/i);
  if (!m) return null;
  return `${m[1].toUpperCase()}-${String(Number(m[2])).padStart(3, '0')}`;
}

export function extractChairCode(text: string): string | null {
  const m = normalizeVi(text).match(/\b(?:ghe)[\s-]?0*(\d{1,2})\b/);
  if (!m) return null;
  return `GHE-${pad2(Number(m[1]))}`;
}

export function extractCustomerName(text: string): string | null {
  // Ưu tiên danh xưng tiếng Việt tự nhiên: "chị Lan", "anh Minh Tuấn", "cô Hoa", "khách Vy"
  const m = text.match(/\b(?:chị|chi|anh|cô|co|chú|chu|bạn|ban|em|khách|khach)\s+([A-ZÀ-Ỹa-zà-ỹ]+(?:\s+[A-ZÀ-Ỹa-zà-ỹ]+){0,2})/u);
  if (!m) return null;
  const stopWords = new Set(['cắt', 'cat', 'nhuộm', 'nhuom', 'uốn', 'uon', 'duỗi', 'duoi', 'gội', 'goi', 'hôm', 'hom', 'nay', 'mai', 'lúc', 'luc', 'vào', 'vao', 'ở', 'o', 'tới', 'toi', 'đến', 'den', 'đặt', 'dat', 'và', 'va', 'với', 'voi', 'cho', 'làm', 'lam', 'hóa', 'hoa', 'đơn', 'don', 'hàng', 'hang', 'ghế', 'ghe']);
  const tokens = m[1].trim().split(/\s+/);
  const kept: string[] = [];
  for (const t of tokens) {
    if (stopWords.has(t.toLowerCase()) || /\d/.test(t)) break;
    kept.push(t);
  }
  if (!kept.length) return null;
  const name = kept.join(' ');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

const SERVICE_KEYWORDS: [string, string[]][] = [
  ['cat', ['cat toc', 'cat thiet ke', 'cat nam', 'cat nu', 'cat']],
  ['nhuom', ['nhuom mau', 'nhuom toc', 'nhuom']],
  ['uon', ['uon toc', 'uon lanh', 'uon nong', 'uon']],
  ['duoi', ['duoi toc', 'ep toc', 'duoi']],
  ['goi', ['goi dau', 'goi duong sinh', 'goi']],
  ['phuc hoi', ['phuc hoi', 'hap dau', 'duong toc', 'keratin']],
  ['tay', ['tay toc', 'highlight', 'balayage']],
];

export function matchServices(text: string, services: ServiceOption[]): number[] {
  const norm = normalizeVi(text);
  const exact: number[] = [];
  for (const s of services) {
    const sNorm = normalizeVi(s.name);
    if (sNorm.length >= 3 && norm.includes(sNorm)) exact.push(s.id);
    else if (s.code && norm.includes(normalizeVi(s.code))) exact.push(s.id);
  }
  if (exact.length) return [...new Set(exact)];

  const matched: number[] = [];
  for (const [key, phrases] of SERVICE_KEYWORDS) {
    if (phrases.some((p) => new RegExp(`\\b${p}\\b`).test(norm))) {
      const hit = services.find((s) => normalizeVi(s.name).includes(key));
      if (hit && !matched.includes(hit.id)) matched.push(hit.id);
    }
  }
  return matched;
}

export function parseCommand(raw: string, todayVn: string, services: ServiceOption[] = []): ParsedCommand {
  const text = raw.trim();
  const norm = normalizeVi(text).replace(/^\//, '');
  const entities: ParsedEntities = {
    phone: extractPhone(text),
    time: extractTime(text),
    date: extractDate(text, todayVn),
    dateRange: extractDateRange(text, todayVn),
    stylistCode: extractStylistCode(text),
    chairCode: extractChairCode(text),
    customerName: extractCustomerName(text),
    month: extractMonth(text, todayVn),
    query: null,
    serviceIds: matchServices(text, services),
  };

  if (!norm) return { intent: 'HELP', confidence: 0, entities };

  // Slash commands tường minh -> confidence 1.0
  if (/^(du-bao-?kho|forecast)/.test(norm)) return { intent: 'STOCK_FORECAST', confidence: 1, entities };
  if (/^(bat-?thuong|anomal)/.test(norm)) return { intent: 'ANOMALY_ALERTS', confidence: 1, entities };
  if (/^(doanh-?thu|revenue|bao-?cao)/.test(norm)) return { intent: 'REVENUE_TODAY', confidence: 1, entities };
  if (/^(sap-?het|ton-?kho|low-?stock|kho)/.test(norm)) return { intent: 'LOW_STOCK', confidence: 1, entities };
  if (/^(ghe-?trong|ghe|chairs?)/.test(norm)) return { intent: 'FREE_CHAIRS', confidence: 1, entities };
  if (/^(don-?nghi|duyet-?nghi|nghi-?phep|leave)/.test(norm)) return { intent: 'PENDING_LEAVES', confidence: 1, entities };
  if (/^(dang-?phuc-?vu|phien|sessions?)/.test(norm)) return { intent: 'ACTIVE_SESSIONS', confidence: 1, entities };
  if (/^(walk-?in|hang-?cho|queue)/.test(norm)) return { intent: 'WALKIN_QUEUE', confidence: 1, entities };
  if (/^(hoa-?hong|commission)/.test(norm)) return { intent: 'MY_COMMISSION', confidence: 1, entities };
  if (/^(ngay-?cua-?toi|lich-?cua-?toi|my-?day)/.test(norm)) return { intent: 'MY_DAY', confidence: 1, entities };
  if (/^(lich-?hom-?nay|lich-?hen|lich\b)/.test(norm) && !entities.phone && !entities.time) {
    return { intent: 'TODAY_APPOINTMENTS', confidence: 0.95, entities };
  }

  // Đặt lịch nhanh
  if (/\b(dat lich|dat cho|book|hen lich|tao lich)\b/.test(norm) || (entities.phone && entities.time)) {
    return { intent: 'BOOK_APPOINTMENT', confidence: 0.92, entities };
  }

  // Check-in khách
  if (/\b(check[\s-]?in|nhan khach|khach toi|khach den)\b/.test(norm)) {
    return { intent: 'CHECK_IN', confidence: 0.92, entities };
  }

  // Doanh thu / báo cáo
  if (/\b(doanh thu|bao cao|tong ket|ban duoc|so sanh chi nhanh|cn1|cn2)\b/.test(norm)) {
    return { intent: 'REVENUE_TODAY', confidence: 0.92, entities };
  }

  // Dự báo hết thuốc / vật tư & cảnh báo bất thường
  if (/\b(du bao|khi nao het|toc do tieu hao|het thuoc)\b/.test(norm)) {
    return { intent: 'STOCK_FORECAST', confidence: 0.94, entities };
  }
  if (/\b(bat thuong|canh bao tho|huy dot bien|khieu nai nhieu|bao hanh nhieu)\b/.test(norm)) {
    return { intent: 'ANOMALY_ALERTS', confidence: 0.94, entities };
  }

  // Hàng sắp hết / kho
  if (/\b(sap het|ton kho|thieu hang|thieu vat tu|nhap hang|nhap kho|het hang)\b/.test(norm)) {
    return { intent: 'LOW_STOCK', confidence: 0.92, entities };
  }

  // Ghế trống
  if (/\b(ghe trong|ghe nao trong|con ghe|xep ghe)\b/.test(norm)) {
    return { intent: 'FREE_CHAIRS', confidence: 0.92, entities };
  }

  // Duyệt đơn nghỉ phép
  if (/\b(don nghi|xin nghi|duyet nghi|nghi phep|cho duyet)\b/.test(norm)) {
    return { intent: 'PENDING_LEAVES', confidence: 0.92, entities };
  }

  // Hoa hồng cá nhân
  if (/\b(hoa hong|commission)\b/.test(norm)) {
    return { intent: 'MY_COMMISSION', confidence: 0.9, entities };
  }

  // Lịch cá nhân
  if (/\b(lich cua toi|ngay cua toi|ca cua toi|khach cua toi)\b/.test(norm)) {
    return { intent: 'MY_DAY', confidence: 0.9, entities };
  }

  // Phiên phục vụ & walk-in
  if (/\b(dang phuc vu|dang lam|phien phuc vu|phien mo)\b/.test(norm)) {
    return { intent: 'ACTIVE_SESSIONS', confidence: 0.9, entities };
  }
  if (/\b(walk[\s-]?in|hang cho|khach cho)\b/.test(norm)) {
    return { intent: 'WALKIN_QUEUE', confidence: 0.9, entities };
  }

  // Lịch hôm nay / ngày cụ thể
  if (/\b(lich hom nay|lich ngay|lich hen|lich mai|co lich nao|hom nay co ai)\b/.test(norm)) {
    return { intent: 'TODAY_APPOINTMENTS', confidence: 0.9, entities };
  }

  // Tìm khách theo SĐT hoặc từ khóa
  if (/\b(tim khach|tra cuu khach|thong tin khach|khach hang|tra sdt|ho so khach)\b/.test(norm) || entities.phone) {
    const cleaned = text
      .replace(/\b(tìm|tim|tra cứu|tra cuu|thông tin|thong tin|khách hàng|khach hang|khách|khach|hồ sơ|ho so|sđt|sdt)\b/giu, '')
      .trim();
    entities.query = entities.phone ?? (cleaned || entities.customerName || null);
    return { intent: 'FIND_CUSTOMER', confidence: entities.query ? 0.88 : 0.6, entities };
  }

  return { intent: 'HELP', confidence: 0.2, entities };
}
