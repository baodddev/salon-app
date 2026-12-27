import { useState } from 'react';
import { api } from '@salon/shared/api';
import { dateTime } from '@salon/shared/format';
import { useLoad } from '../../lib/util';
import type { AuditLog } from '../../lib/types';
import { ErrorAlert, Loading, PageHead } from '../../components/ui';

const ENTITIES = [
  '', 'Appointment', 'Branch', 'ClosedDay', 'Customer', 'Employee', 'WorkShift', 'LeaveRequest',
  'ServiceSession', 'ServiceSessionItem', 'SalonService', 'Invoice', 'Payment',
  'CashDrawerShift', 'DiscountApprovalRequest', 'Promotion', 'ServicePackage', 'Voucher',
  'Product', 'Supplier', 'Equipment', 'Complaint', 'ExpenseRecord', 'Review',
];
const ENTITY_LABEL: Record<string, string> = {
  '': 'Tất cả', Appointment: 'Lịch hẹn', Branch: 'Chi nhánh', ClosedDay: 'Ngày nghỉ lễ', Customer: 'Khách hàng',
  Employee: 'Nhân viên', WorkShift: 'Ca làm', LeaveRequest: 'Xin nghỉ phép',
  ServiceSession: 'Phiên phục vụ', ServiceSessionItem: 'Dịch vụ trong phiên', SalonService: 'Dịch vụ',
  Invoice: 'Hóa đơn', Payment: 'Thanh toán', CashDrawerShift: 'Ca két tiền mặt',
  DiscountApprovalRequest: 'Duyệt giảm giá', Promotion: 'Khuyến mãi', ServicePackage: 'Gói dịch vụ',
  Voucher: 'Voucher', Product: 'Kho / Sản phẩm', Supplier: 'Nhà cung cấp',
  Equipment: 'Thiết bị', Complaint: 'Khiếu nại', ExpenseRecord: 'Chi phí', Review: 'Đánh giá',
};

export function AuditPage() {
  const [entity, setEntity] = useState('');
  const logs = useLoad(() => api<AuditLog[]>('/audit-logs', { query: { entity: entity || undefined } }), [entity]);
  return (
    <div className="page stack">
      <PageHead title="Nhật ký thao tác" sub="200 thao tác quan trọng gần nhất: đổi giá, hủy hóa đơn, no-show, phân công, thanh toán…" />
      <label className="row" style={{ gap: 8 }}>
        <span className="small">Đối tượng</span>
        <select className="input" style={{ width: 220 }} value={entity} onChange={(e) => setEntity(e.target.value)}>
          {ENTITIES.map((e) => <option key={e} value={e}>{ENTITY_LABEL[e]}</option>)}
        </select>
      </label>
      <ErrorAlert error={logs.error} />
      {logs.loading && !logs.data && <Loading />}
      {logs.data && (
        <div className="card flush table-wrap">
          <table className="table">
            <thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Thao tác</th><th>Nội dung</th></tr></thead>
            <tbody>
              {logs.data.map((l) => (
                <tr key={l.id}>
                  <td className="small" style={{ whiteSpace: 'nowrap' }}>{dateTime(l.createdAt)}</td>
                  <td>{l.actorName}</td>
                  <td><span className="badge neutral">{l.action}</span></td>
                  <td>{l.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
