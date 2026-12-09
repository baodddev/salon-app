import { useState } from 'react';
import { api } from '@salon/shared/api';
import { vnd } from '@salon/shared/format';
import { POSITION_LABEL } from '../../lib/labels';
import { monthNow, useLoad } from '../../lib/util';
import { exportXlsx } from '../../lib/xlsx';
import { useEmployees } from '../../lib/data';
import type { CommissionResult } from '../../lib/types';
import { ErrorAlert, Field, Loading, PageHead } from '../../components/ui';
import { CommissionTable } from '../stylist/MyCommission';

export function CommissionsPage() {
  const emps = useEmployees();
  const [month, setMonth] = useState(monthNow());
  const [empId, setEmpId] = useState<number | null>(null);
  const staff = (emps.data ?? []).filter((e) => e.position === 'STYLIST' || e.position === 'ASSISTANT');
  const id = empId ?? staff[0]?.id ?? null;
  const data = useLoad(() => (id ? api<CommissionResult>(`/commissions/${id}`, { query: { month } }) : Promise.resolve(null)), [id, month]);
  const emp = staff.find((e) => e.id === id);

  const exportLines = () =>
    data.data && exportXlsx(`hoa-hong_${emp?.code ?? id}_${month}.xlsx`, [{
      name: 'Hoa hồng',
      header: ['Ngày chốt', 'Hóa đơn', 'Dịch vụ', 'Vai trò', 'Giá cơ sở', 'Cách tính', 'Hoa hồng'],
      rows: [
        ...data.data.lines.map((l) => [l.earnedAt.slice(0, 10), l.invoiceCode, l.serviceName, l.role === 'LEAD_STYLIST' ? 'Thợ chính' : 'Thợ phụ', l.baseAmount, l.formula, l.amount]),
        ['', '', '', '', '', 'Tổng', data.data.total],
      ],
    }]);

  return (
    <div className="page stack">
      <PageHead
        actions={<button type="button" className="btn btn-outline btn-sm" disabled={!data.data} onClick={exportLines}>Xuất Excel</button>}
        title="Hoa hồng nhân viên" sub="Dòng hoa hồng được chốt khi hóa đơn thanh toán thành công và không đổi khi chính sách thay đổi." />
      <div className="row">
        <Field label="Nhân viên">
          <select className="input" value={id ?? ''} onChange={(e) => setEmpId(Number(e.target.value))}>
            {staff.map((e) => <option key={e.id} value={e.id}>{e.fullName} · {POSITION_LABEL[e.position]}</option>)}
          </select>
        </Field>
        <Field label="Tháng">
          <input className="input" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </Field>
      </div>
      <ErrorAlert error={data.error ?? emps.error} />
      {data.loading && !data.data && <Loading />}
      {data.data && <CommissionTable data={data.data} title={`${emp?.fullName ?? ''} · tháng ${month.slice(5)}/${month.slice(0, 4)}`} />}
      {data.data && <p className="muted small" style={{ margin: 0 }}>Tổng hoa hồng: {vnd(data.data.total)}</p>}
    </div>
  );
}
