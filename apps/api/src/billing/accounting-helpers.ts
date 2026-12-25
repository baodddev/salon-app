/**
 * Các hàm tính toán kế toán thuần (COGS bình quân gia quyền & phân bổ lương theo ngày lịch thực tế).
 */
export function weightedAverageCost(oldStock: number, oldAvgCost: number, addedQty: number, unitCost: number): number {
  const safeOldStock = Math.max(0, oldStock);
  const totalQty = safeOldStock + addedQty;
  if (totalQty <= 0) return Math.max(0, Math.round(unitCost));
  if (safeOldStock === 0) return Math.max(0, Math.round(unitCost));
  return Math.max(0, Math.round((safeOldStock * Math.max(0, oldAvgCost) + addedQty * Math.max(0, unitCost)) / totalQty));
}

/**
 * Phân bổ lương tháng theo ĐÚNG số ngày của từng tháng lịch trong khoảng [from, to] (YYYY-MM-DD).
 * Xử lý đúng tháng 28/29/30/31 ngày và các kỳ vắt qua nhiều tháng.
 */
export function prorateMonthlySalary(monthlyTotal: number, from: string, to: string): number {
  if (monthlyTotal <= 0 || from > to) return 0;
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  let cursor = new Date(Date.UTC(fy, fm - 1, fd));
  const end = new Date(Date.UTC(ty, tm - 1, td));
  let sum = 0;
  while (cursor <= end) {
    const y = cursor.getUTCFullYear();
    const m = cursor.getUTCMonth();
    const daysInMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    sum += monthlyTotal / daysInMonth;
    cursor = new Date(Date.UTC(y, m, cursor.getUTCDate() + 1));
  }
  return Math.round(sum);
}

/** Kiểm tra mức giảm giá thủ công có vượt ngưỡng cần duyệt (maker-checker) hay không. */
export function requiresDiscountApproval(
  discountAmount: number,
  subtotal: number,
  thresholdVnd: number,
  thresholdPercent: number,
): boolean {
  if (discountAmount <= 0) return false;
  if (discountAmount >= thresholdVnd) return true;
  if (subtotal > 0 && discountAmount / subtotal >= thresholdPercent) return true;
  return false;
}
