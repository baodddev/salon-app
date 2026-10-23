import { FormEvent, useState } from 'react';
import { api } from '@salon/shared/api';
import { date, vnd } from '@salon/shared/format';
import { POSITION_LABEL } from '../../lib/labels';
import { monthNow, useAction, useLoad } from '../../lib/util';
import type { PayrollDetail, PayrollRow } from '../../lib/types';
import { Modal } from '../../components/Overlay';
import { ErrorAlert, Field, Loading, PageHead } from '../../components/ui';

const MonthInput = ({ month, onChange }: { month: string; onChange: (m: string) => void }) => (
  <label className="row" style={{ gap: 8 }}>
    <span className="small">Tháng</span>
    <input className="input date-input" type="month" value={month} onChange={(e) => e.target.value && onChange(e.target.value)} />
  </label>
);

function Breakdown({ d }: { d: PayrollDetail }) {
  return (
    <div className="stack">
      <table className="table">
        <tbody>
          <tr><td>Lương cơ bản</td><td className="num">{vnd(d.baseSalary)}</td></tr>
          <tr><td>Hoa hồng đã chốt</td><td className="num">{vnd(d.commission)}</td></tr>
          <tr><td>Thưởng / phạt / tạm ứng</td><td className="num">{vnd(d.adjustments)}</td></tr>
          <tr><td><strong>Thực nhận</strong></td><td className="num"><strong>{vnd(d.net)}</strong></td></tr>
        </tbody>
      </table>
      <span className="muted small">{d.shifts} ca làm trong tháng</span>
    </div>
  );
}

function AdjustDialog({ row, onClose, onChanged }: { row: PayrollRow; onClose: () => void; onChanged: () => void }) {
  const d = useLoad(() => api<PayrollDetail>(`/payroll/${row.employeeId}`, { query: { month: row.month } }), [row.employeeId, row.month]);
  const [sign, setSign] = useState<1 | -1>(1);
  const [amount, setAmount] = useState('');
  const [desc, setDesc] = useState('');
  const act = useAction();

  async function add(e: FormEvent) {
    e.preventDefault();
    const n = Math.round(Number(amount));
    if (!n || n < 0 || !desc.trim()) return act.setError('Nhập số tiền lớn hơn 0 và lý do');
    const r = await act.run(() => api(`/payroll/adjustments`, { body: { employeeId: row.employeeId, month: row.month, amount: sign * n, description: desc.trim() } }));
    if (r) { setAmount(''); setDesc(''); d.reload(); onChanged(); }
  }
  async function remove(id: number) {
    if (await act.run(() => api(`/payroll/adjustments/${id}`, { method: 'DELETE' }))) { d.reload(); onChanged(); }
  }

  return (
    <Modal title={row.fullName} eyebrow={`Lương tháng ${row.month.slice(5)}/${row.month.slice(0, 4)}`} onClose={onClose} footer={<button type="button" className="btn btn-outline" onClick={onClose}>Đóng</button>}>
      <div className="stack">
        <ErrorAlert error={act.error ?? d.error} />
        {d.loading && !d.data && <Loading />}
        {d.data && <Breakdown d={d.data} />}
        {d.data && d.data.adjustmentList.length > 0 && (
          <ul className="small" style={{ margin: 0 }}>
            {d.data.adjustmentList.map((a) => (
              <li key={a.id}>
                {date(a.createdAt).slice(0, 5)} · {a.description}: <strong>{a.amount > 0 ? '+' : ''}{vnd(a.amount)}</strong>
                <button type="button" className="btn btn-ghost btn-sm" disabled={act.busy} onClick={() => remove(a.id)}>Xóa</button>
              </li>
            ))}
          </ul>
        )}
        <form className="stack" onSubmit={add} noValidate>
          <div className="form-grid">
            <Field label="Loại">
              <select className="input" value={sign} onChange={(e) => setSign(Number(e.target.value) as 1 | -1)}>
                <option value={1}>Cộng (thưởng, phụ cấp)</option>
                <option value={-1}>Trừ (phạt, tạm ứng)</option>
              </select>
            </Field>
            <Field label="Số tiền (₫)"><input className="input" type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            <Field label="Lý do"><input className="input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="VD: thưởng doanh số" maxLength={200} /></Field>
          </div>
          <div className="row"><button type="submit" className="btn btn-gold btn-sm" disabled={act.busy}>Thêm khoản</button></div>
        </form>
      </div>
    </Modal>
  );
}

export function PayrollPage() {
  const [month, setMonth] = useState(monthNow());
  const rows = useLoad(() => api<PayrollRow[]>('/payroll', { query: { month } }), [month]);
  const [open, setOpen] = useState<PayrollRow | null>(null);
  const list = rows.data ?? [];
  const sum = (k: 'baseSalary' | 'commission' | 'adjustments' | 'net') => list.reduce((s, r) => s + r[k], 0);

  return (
    <div className="page stack">
      <PageHead title="Bảng lương" sub="Thực nhận = lương cơ bản + hoa hồng đã chốt + thưởng/phạt/tạm ứng. Lương cơ bản đặt ở trang Nhân viên." actions={<MonthInput month={month} onChange={setMonth} />} />
      <ErrorAlert error={rows.error} />
      {rows.loading && !rows.data && <Loading />}
      <div className="card flush table-wrap">
        <table className="table">
          <thead>
            <tr><th>Nhân viên</th><th className="num">Ca</th><th className="num">Lương cơ bản</th><th className="num">Hoa hồng</th><th className="num">Điều chỉnh</th><th className="num">Thực nhận</th><th /></tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.employeeId}>
                <td>{r.fullName}<div className="muted small">{POSITION_LABEL[r.position]}</div></td>
                <td className="num">{r.shifts}</td>
                <td className="num">{vnd(r.baseSalary)}</td>
                <td className="num">{vnd(r.commission)}</td>
                <td className="num">{vnd(r.adjustments)}</td>
                <td className="num"><strong>{vnd(r.net)}</strong></td>
                <td><button type="button" className="btn btn-outline btn-sm" onClick={() => setOpen(r)}>Chi tiết</button></td>
              </tr>
            ))}
            {list.length > 0 && (
              <tr>
                <td><strong>Tổng</strong></td><td />
                <td className="num">{vnd(sum('baseSalary'))}</td>
                <td className="num">{vnd(sum('commission'))}</td>
                <td className="num">{vnd(sum('adjustments'))}</td>
                <td className="num"><strong>{vnd(sum('net'))}</strong></td><td />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {open && <AdjustDialog row={open} onClose={() => setOpen(null)} onChanged={rows.reload} />}
    </div>
  );
}

export function MyPayroll() {
  const [month, setMonth] = useState(monthNow());
  const d = useLoad(() => api<PayrollDetail>('/payroll/mine', { query: { month } }), [month]);
  return (
    <div className="page stack">
      <PageHead title="Lương của tôi" actions={<MonthInput month={month} onChange={setMonth} />} />
      <ErrorAlert error={d.error} />
      {d.loading && !d.data && <Loading />}
      {d.data && (
        <section className="card stack">
          <div className="spread">
            <h2 className="section-title">Tháng {Number(month.slice(5))}/{month.slice(0, 4)}</h2>
            <div className="big-money">{vnd(d.data.net)}</div>
          </div>
          <Breakdown d={d.data} />
          {d.data.adjustmentList.length > 0 && (
            <ul className="small" style={{ margin: 0 }}>
              {d.data.adjustmentList.map((a) => <li key={a.id}>{date(a.createdAt).slice(0, 5)} · {a.description}: <strong>{a.amount > 0 ? '+' : ''}{vnd(a.amount)}</strong></li>)}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
