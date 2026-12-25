import { POSITION_LABEL } from '../../lib/labels';
import { exportXlsx, rangeTag } from '../../lib/xlsx';
import type { BranchComparison, CustomerAnalysis, Summary } from '../../lib/types';

/** Tách logic xuất Excel khỏi component Dashboard (SRP). */
export async function exportDashboardExcel(params: {
  summary: Summary;
  scopeName: string;
  branchId: string;
  compare: BranchComparison | null;
  customers: CustomerAnalysis | null;
}): Promise<void> {
  const { summary: s, scopeName, branchId, compare: c, customers: cu } = params;
  await exportXlsx(`bao-cao-doanh-thu_${rangeTag(s.from, s.to)}${branchId ? `_cn${branchId}` : ''}.xlsx`, [
    {
      name: 'Tổng quan',
      header: ['Chỉ tiêu', 'Giá trị'],
      rows: [
        ['Phạm vi', scopeName],
        ['Từ ngày', s.from],
        ['Đến ngày', s.to],
        ['Doanh thu', s.revenue],
        ['Số hóa đơn', s.invoices],
        ['Giảm giá', s.discounts],
        ['Chi phí', s.expenses],
        ['Hoa hồng', s.commissions],
        ['Lợi nhuận ước tính', s.profitEstimate],
        ...(cu
          ? ([
              ['Khách trong kỳ', cu.customers],
              ['Khách quay lại', cu.returning],
              ['Giá trị TB mỗi khách', cu.averagePerCustomer],
            ] as [string, number][])
          : []),
      ],
    },
    { name: 'Theo ngày', header: ['Ngày', 'Doanh thu', 'Số hóa đơn'], rows: s.byDay.map((d) => [d.date, d.revenue, d.invoices]) },
    { name: 'Theo dịch vụ', header: ['Dịch vụ', 'Lượt', 'Doanh thu'], rows: s.byService.map((d) => [d.name, d.count, d.revenue]) },
    {
      name: 'Theo nhân viên',
      header: ['Mã', 'Nhân viên', 'Vai trò', 'Lượt thợ chính', 'Lượt thợ phụ', 'Doanh thu', 'Hoa hồng'],
      rows: s.byEmployee.map((e) => [e.code, e.fullName, POSITION_LABEL[e.position], e.leadCount, e.assistCount, e.revenue, e.commission]),
    },
    ...(c
      ? [
          {
            name: 'Theo chi nhánh',
            header: ['Mã', 'Chi nhánh', 'Doanh thu', 'Số hóa đơn', 'Số khách', 'Hoa hồng'],
            rows: [
              ...c.branches.map((b) => [b.code, b.name, b.revenue, b.invoices, b.customers, b.commission]),
              ['', 'Toàn hệ thống', c.total.revenue, c.total.invoices, c.total.customers, c.total.commission],
            ],
          },
        ]
      : []),
    ...(cu
      ? [
          {
            name: 'Khách lâu không quay lại',
            header: ['Mã', 'Khách', 'SĐT', 'Lần cuối', 'Số ngày', 'Số lần ghé', 'Tổng chi tiêu'],
            rows: cu.inactive.map((k) => [k.code, k.fullName, k.phone, k.lastVisitAt.slice(0, 10), k.daysSince, k.visitCount, k.totalSpend]),
          },
        ]
      : []),
  ]);
}
