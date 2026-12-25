/** Định dạng tiền tệ dùng chung trong backend (tránh lặp `fmtVnd` giữa các module). */
export function fmtVnd(value: number | null | undefined): string {
  return `${Math.round(value || 0).toLocaleString('vi-VN')} ₫`;
}
