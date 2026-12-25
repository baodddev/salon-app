import { ReactNode } from 'react';
import { useLanguage } from '../lib/language';

interface Props {
  eyebrow?: string;
  title: string;
  lead: ReactNode;
  perks?: string[];
  children: ReactNode;
}

const DEFAULT_PERKS_VI = [
  'Xem lịch hẹn sắp tới, đổi giờ hoặc hủy ngay trên web.',
  'Lưu lại dịch vụ đã làm và hóa đơn để dễ đặt lại.',
  'Nhận ưu đãi lần đầu khi đăng ký thành viên.',
];

const DEFAULT_PERKS_EN = [
  'View, reschedule, or cancel upcoming appointments online.',
  'Keep your past visits and receipts ready for quick rebooking.',
  'Receive a first-visit welcome offer as a new member.',
];

/** Khung hai cột sạch cho các trang đăng nhập, đăng ký và đổi mật khẩu. */
export default function AuthShell({ title, lead, perks, children }: Props) {
  const { language } = useLanguage();
  const items = perks ?? (language === 'vi' ? DEFAULT_PERKS_VI : DEFAULT_PERKS_EN);

  return (
    <div className="container page-shell">
      <div className="auth-layout">
        <div className="auth-intro">
          <h1>{title}</h1>
          <div className="lead">{lead}</div>
          {items.length > 0 && (
            <ul className="auth-perks">
              {items.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
        </div>
        <div className="auth-form-panel">{children}</div>
      </div>
    </div>
  );
}
