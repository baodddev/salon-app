/** Quy tắc hạn dùng của voucher và gói dịch vụ. Thuần, so sánh chuỗi ngày "YYYY-MM-DD" giờ Việt Nam. */
export const PrepaidRules = {
  /** Lý do voucher không áp được, null nếu dùng được. `expiresOn` là ngày cuối còn dùng được. */
  voucherProblem(v: { active: boolean; invoiceId: number | null; expiresOn: string }, today: string): string | null {
    if (!v.active) return 'Voucher đã bị vô hiệu';
    if (v.invoiceId) return 'Voucher đã được dùng';
    if (v.expiresOn < today) return `Voucher đã hết hạn từ ${v.expiresOn}`;
    return null;
  },

  /** Gói còn dùng được: còn lần, chưa hết hạn, chưa bị hủy cùng hóa đơn bán. */
  packageUsable(p: { active: boolean; remaining: number; expiresOn: string }, today: string): boolean {
    return p.active && p.remaining > 0 && p.expiresOn >= today;
  },

  /** Chọn gói dùng trước: hạn gần nhất. Trả về null nếu không có gói nào dùng được. */
  pickPackage<T extends { active: boolean; remaining: number; expiresOn: string }>(list: T[], today: string): T | null {
    return list.filter((p) => PrepaidRules.packageUsable(p, today)).sort((a, b) => a.expiresOn.localeCompare(b.expiresOn))[0] ?? null;
  },
};
