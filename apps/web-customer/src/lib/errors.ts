import { ApiError } from '@salon/shared/api';
import type { Language } from './language';

/** Messages exposed to customers must be understood in either language. */
export function customerError(error: unknown, language: Language): string {
  const choose = (vi: string, en: string) => language === 'vi' ? vi : en;
  if (!(error instanceof ApiError)) return choose('Không thể kết nối. Vui lòng kiểm tra mạng và thử lại.', 'Could not connect. Please check your connection and try again.');
  const known: Record<string, [string, string]> = {
    'Sai tài khoản hoặc mật khẩu': ['Số điện thoại hoặc mật khẩu không đúng.', 'The phone number or password is incorrect.'],
    'Tài khoản đã bị khóa — liên hệ chủ salon': ['Tài khoản đã bị khóa. Vui lòng liên hệ salon.', 'Your account is locked. Please contact the salon.'],
    'Mật khẩu hiện tại không đúng': ['Mật khẩu hiện tại không đúng.', 'Your current password is incorrect.'],
    'Mật khẩu mới phải khác mật khẩu cũ': ['Mật khẩu mới phải khác mật khẩu cũ.', 'Your new password must differ from the current password.'],
    'Số điện thoại đã có tài khoản — hãy đăng nhập hoặc dùng "Quên mật khẩu"': ['Số điện thoại đã có tài khoản. Hãy đăng nhập hoặc lấy lại mật khẩu.', 'This phone number already has an account. Sign in or reset your password.'],
    'Số điện thoại này đã có lịch sử tại salon. Vui lòng đến quầy hoặc gọi hotline để lễ tân xác minh và liên kết tài khoản.': ['Số điện thoại đã có lịch sử tại salon. Vui lòng đến quầy hoặc gọi salon để xác minh và liên kết tài khoản.', 'This phone number has a salon history. Please visit or call the salon to verify and link your account.'],
  };
  const message = known[error.message];
  if (message) return choose(...message);
  if (error.rule === 'BR-18') return choose('Không thể thay đổi lịch sát giờ hẹn. Vui lòng gọi salon để được hỗ trợ.', 'This appointment is too close to change online. Please call the salon for help.');
  if (error.rule === 'BR-OPEN') return choose('Bạn đã đạt số lịch hẹn đang mở tối đa. Vui lòng hủy bớt hoặc gọi salon.', 'You have reached the maximum number of open appointments. Please cancel one or call the salon.');
  if (error.status === 401) return choose('Phiên đăng nhập không còn hiệu lực. Vui lòng đăng nhập lại.', 'Your session has expired. Please sign in again.');
  if (error.status === 429) return choose('Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.', 'Too many requests. Please try again later.');
  if (error.status >= 500) return choose('Hệ thống đang gặp sự cố. Vui lòng thử lại sau.', 'The service is temporarily unavailable. Please try again later.');
  if (language === 'vi' && error.status === 400 && /[À-ỹ]/.test(error.message)) return error.message;
  return choose('Không thể thực hiện yêu cầu. Vui lòng kiểm tra thông tin hoặc liên hệ salon.', 'Could not complete your request. Please check your details or contact the salon.');
}
