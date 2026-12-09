import { ReportsService } from './reports.module';

/** DataSource giả: trả lần lượt các tập kết quả đã định sẵn cho mỗi lần query. */
const svcWith = (...results: unknown[][]) => {
  const query = jest.fn();
  results.forEach((r) => query.mockResolvedValueOnce(r));
  return { svc: new ReportsService({ query } as any), query };
};

describe('ReportsService.branches', () => {
  it('tổng toàn hệ thống bằng tổng các chi nhánh, số khách đếm không trùng', async () => {
    const { svc } = svcWith(
      [
        { id: 1, code: 'CN-01', name: 'Quận 1', revenue: '3000000', invoices: '4', customers: '3', commission: '300000' },
        { id: 2, code: 'CN-02', name: 'Thảo Điền', revenue: '2000000', invoices: '2', customers: '2', commission: '150000' },
      ],
      [{ customers: '4' }],
    );
    const r = await svc.branches('2026-11-01', '2026-11-30');
    expect(r.total).toEqual({ revenue: 5000000, invoices: 6, commission: 450000, customers: 4 });
    expect(r.branches.map((b: { revenue: number }) => b.revenue)).toEqual([3000000, 2000000]);
  });
});

describe('ReportsService.customers', () => {
  it('tính tỷ lệ quay lại và giá trị trung bình mỗi khách', async () => {
    const { svc, query } = svcWith([{ customers: '4', returning: '1', revenue: '2000000' }], [{ id: 9, code: 'KH-9', fullName: 'A', phone: '0900000000', lastVisitAt: '2026-08-01', visitCount: '3', totalSpend: '900000', daysSince: '100' }]);
    const r = await svc.customers('2026-11-01', '2026-11-30', null, 60);
    expect(r.returningRate).toBe(0.25);
    expect(r.averagePerCustomer).toBe(500000);
    expect(r.inactive[0]).toMatchObject({ id: 9, daysSince: 100, totalSpend: 900000 });
    expect(query.mock.calls[1][1]).toEqual([60, null]);
  });

  it('không chia cho 0 khi kỳ không có khách, và giới hạn số ngày hợp lệ', async () => {
    const { svc, query } = svcWith([{ customers: '0', returning: '0', revenue: '0' }], []);
    const r = await svc.customers(undefined, undefined, 2, 99999);
    expect(r.returningRate).toBe(0);
    expect(r.averagePerCustomer).toBe(0);
    expect(query.mock.calls[1][1]).toEqual([3650, 2]);
  });
});
