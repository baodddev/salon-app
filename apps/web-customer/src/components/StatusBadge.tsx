import { useLanguage } from '../lib/language';

interface Props {
  status: string;
  map: Record<string, { label: string; tone: string }>;
}

const TONE_CLASS: Record<string, string> = {
  ok: 'badge--ok',
  warn: 'badge--warn',
  bad: 'badge--bad',
  info: 'badge--info',
  gold: 'badge--accent',
  accent: 'badge--accent',
  neutral: 'badge--neutral',
};

const ENGLISH: Record<string, string> = {
  'Chờ xác nhận': 'Pending confirmation',
  'Đã xác nhận': 'Confirmed',
  'Đến trễ': 'Late',
  'Đã check-in': 'Checked in',
  'Đang phục vụ': 'In service',
  'Hoàn thành': 'Completed',
  'Đã hủy': 'Cancelled',
  'Vắng mặt': 'No-show',
  'Nháp': 'Draft',
  'Chờ thanh toán': 'Awaiting payment',
  'Đã thanh toán': 'Paid',
  'Đã tiếp nhận': 'Received',
  'Đang xử lý': 'In progress',
  'Chờ khách': 'Waiting for customer',
  'Đã giải quyết': 'Resolved',
  'Đã đóng': 'Closed',
  'Đã đồng ý': 'Accepted',
  'Không chọn': 'Declined',
  'Cần tư vấn thêm': 'Follow-up needed',
};

/** Nhãn trạng thái dùng bảng ánh xạ từ @salon/shared/format. */
export default function StatusBadge({ status, map }: Props) {
  const { language } = useLanguage();
  const s = map[status] ?? { label: status, tone: 'neutral' };
  const toneClass = TONE_CLASS[s.tone] ?? 'badge--neutral';
  return (
    <span className={`badge ${toneClass}`}>
      {language === 'en' ? ENGLISH[s.label] ?? s.label : s.label}
    </span>
  );
}
