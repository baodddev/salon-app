import { useLanguage } from '../lib/language';

interface Props {
  status: string;
  map: Record<string, { label: string; tone: string }>;
}

/** Nhãn trạng thái dùng bảng ánh xạ trong lib/format. */
export default function StatusBadge({ status, map }: Props) {
  const { language } = useLanguage();
  const s = map[status] ?? { label: status, tone: 'neutral' };
  const english: Record<string, string> = { 'Chờ xác nhận': 'Pending confirmation', 'Đã xác nhận': 'Confirmed', 'Đến trễ': 'Late', 'Đã check-in': 'Checked in', 'Đang phục vụ': 'In service', 'Hoàn thành': 'Completed', 'Đã hủy': 'Cancelled', 'Vắng mặt': 'No-show', 'Nháp': 'Draft', 'Chờ thanh toán': 'Awaiting payment', 'Đã thanh toán': 'Paid', 'Đã tiếp nhận': 'Received', 'Đang xử lý': 'In progress', 'Chờ khách': 'Waiting for customer', 'Đã giải quyết': 'Resolved', 'Đã đóng': 'Closed' };
  Object.assign(english, { 'Đã đồng ý': 'Accepted', 'Không chọn': 'Declined', 'Cần tư vấn thêm': 'Follow-up needed' });
  return <span className={`badge ${s.tone}`}>{language === 'en' ? english[s.label] ?? s.label : s.label}</span>;
}
