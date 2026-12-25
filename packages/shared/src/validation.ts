/** Quy tắc kiểm tra và định dạng dùng chung giữa web khách và web nhân viên. */

/** SĐT di động VN. Chuỗi toàn số 0 là hồ sơ "khách vãng lai" nội bộ nên không được nhập. */
export const PHONE_RE = /^(?!0+$)0\d{9,10}$/;
export const PHONE_MSG = 'Số điện thoại không hợp lệ';

/** Ẩn bớt số điện thoại để hiển thị an toàn: 0988 ••• 571. */
export function maskPhone(phone?: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7) return phone;
  return `${digits.slice(0, 3)} ••• ${digits.slice(-3)}`;
}
