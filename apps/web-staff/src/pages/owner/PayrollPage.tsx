import { FormEvent, useEffect, useState } from 'react';
import { api } from '@salon/shared/api';
import { date, dateTime, vnd } from '@salon/shared/format';
import { POSITION_LABEL } from '../../lib/labels';
import { monthNow, useAction, useLoad } from '../../lib/util';
import { exportXlsx } from '../../lib/xlsx';
import type { PayrollDetail as BaseDetail, PayrollRow as BaseRow } from '../../lib/types';
import { Modal } from '../../components/Overlay';
import { ErrorAlert, Field, Loading, OkAlert, PageHead } from '../../components/ui';

type AttendanceTotals = { workedUnits: number; absentDays: number; attendanceDeduction: number; earnedBaseSalary: number; missingCheckoutCount: number };
type PayrollRow = BaseRow & AttendanceTotals;
type PayrollDetail = BaseDetail & AttendanceTotals;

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
          <tr><td>Giảm theo công</td><td className="num">{vnd(d.attendanceDeduction)}</td></tr>
          <tr><td>Lương cơ bản thực hưởng</td><td className="num">{vnd(d.earnedBaseSalary)}</td></tr>
          <tr><td>Hoa hồng đã chốt</td><td className="num">{vnd(d.commission)}</td></tr>
          <tr><td>Thưởng / phạt / tạm ứng</td><td className="num">{vnd(d.adjustments)}</td></tr>
          <tr><td><strong>Thực nhận</strong></td><td className="num"><strong>{vnd(d.net)}</strong></td></tr>
        </tbody>
      </table>
      <span className="muted small">{d.shifts} ca làm trong tháng</span>
      <span className="small">{d.workedUnits.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} công ghi nhận · {d.absentDays} ca vắng</span>
      {d.missingCheckoutCount > 0 && <span className="badge warn">Tạm tính · {d.missingCheckoutCount} ca thiếu giờ ra</span>}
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
  const sum = (k: 'baseSalary' | 'attendanceDeduction' | 'earnedBaseSalary' | 'commission' | 'adjustments' | 'net') => list.reduce((s, r) => s + r[k], 0);

  return (
    <div className="page stack">
      <PageHead
        title="Bảng lương"
        sub="Thực nhận gồm lương cơ bản sau giảm công, hoa hồng đã chốt và các khoản điều chỉnh."
        actions={
          <>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={list.length === 0}
              onClick={() => exportXlsx(`bang-luong_${month}.xlsx`, [{
                name: `Lương ${month}`,
                header: ['Mã', 'Nhân viên', 'Vai trò', 'Ca', 'Lương cơ bản', 'Giảm công', 'Lương theo công', 'Hoa hồng', 'Điều chỉnh', 'Thực nhận'],
                rows: [
                  ...list.map((r) => [r.code, r.fullName, POSITION_LABEL[r.position], r.shifts, r.baseSalary, r.attendanceDeduction, r.earnedBaseSalary, r.commission, r.adjustments, r.net]),
                  ['', 'Tổng', '', '', sum('baseSalary'), sum('attendanceDeduction'), sum('earnedBaseSalary'), sum('commission'), sum('adjustments'), sum('net')],
                ],
              }])}
            >
              Xuất Excel
            </button>
            <MonthInput month={month} onChange={setMonth} />
          </>
        }
      />
      <ErrorAlert error={rows.error} />
      {rows.loading && !rows.data && <Loading />}
      <div className="card flush table-wrap">
        <table className="table">
          <thead>
            <tr><th>Nhân viên</th><th className="num">Ca</th><th className="num">Lương cơ bản</th><th className="num">Giảm công</th><th className="num">Lương theo công</th><th className="num">Hoa hồng</th><th className="num">Điều chỉnh</th><th className="num">Thực nhận</th><th /></tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.employeeId}>
                <td>{r.fullName}<div className="muted small">{POSITION_LABEL[r.position]}</div></td>
                <td className="num">{r.shifts}</td>
                <td className="num">{vnd(r.baseSalary)}</td>
                <td className="num">{vnd(r.attendanceDeduction)}</td>
                <td className="num">{vnd(r.earnedBaseSalary)}</td>
                <td className="num">{vnd(r.commission)}</td>
                <td className="num">{vnd(r.adjustments)}</td>
                <td className="num"><strong>{vnd(r.net)}</strong>{r.missingCheckoutCount > 0 && <div className="small">Tạm tính · thiếu giờ ra</div>}</td>
                <td><button type="button" className="btn btn-outline btn-sm" onClick={() => setOpen(r)}>Chi tiết</button></td>
              </tr>
            ))}
            {list.length > 0 && (
              <tr>
                <td><strong>Tổng</strong></td><td />
                <td className="num">{vnd(sum('baseSalary'))}</td>
                <td className="num">{vnd(sum('attendanceDeduction'))}</td>
                <td className="num">{vnd(sum('earnedBaseSalary'))}</td>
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
      <MyAttendance key={month} month={month} />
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

type PunchDay = { shiftId: number; date: string; branchId: number; branchName: string; startTime: string; endTime: string;
  checkedInAt?: string; checkedOutAt?: string; late: boolean; early: boolean; status: string };

const ATTENDANCE_STATUS: Record<string, string> = {
  LEGACY: 'Chưa áp dụng chấm công', PENDING: 'Chưa kết thúc ca', OPEN: 'Đang trong ca',
  COMPLETE: 'Đủ hai mốc', MISSING_CHECKOUT: 'Thiếu giờ ra', ABSENT: 'Vắng',
};

function MyAttendance({ month }: { month: string }) {
  const history = useLoad(() => api<{ effectiveDate: string; pinConfigured: boolean; rows: PunchDay[] }>('/attendance/mine', { query: { month } }));
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const action = useAction();
  const qrAction = useAction();
  const [qr, setQr] = useState<{ image: string; checkout: boolean; expiresAt: number } | null>(null);

  useEffect(() => {
    if (!qr) return;
    const timer = window.setTimeout(() => setQr(null), Math.max(0, qr.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [qr]);

  async function showQr(checkout: boolean) {
    setQr(null);
    const generated = await qrAction.run(async () => {
      const { toDataURL } = await import('qrcode');
      const requestedAt = Date.now();
      const { token, expiresIn } = await api<{ token: string; expiresIn: number }>('/attendance/mine/qr', { body: { checkout } });
      return { image: await toDataURL(token, { width: 320 }), checkout, expiresAt: requestedAt + expiresIn * 1000 };
    });
    if (generated) setQr(generated);
  }

  async function setPersonalPin(event: FormEvent) {
    event.preventDefault();
    if (action.busy || !/^\d{6}$/.test(pin)) return;
    const saved = await action.run(() => api('/attendance/mine/pin', { method: 'PUT', body: { currentPassword: password, pin } }), 'Đã lưu PIN cá nhân');
    setPassword('');
    setPin('');
    if (saved) void history.reload();
  }

  return (
    <section className="card stack">
      <h2 className="section-title">Chấm công của tôi</h2>
      <ErrorAlert error={history.error} />
      {history.loading && !history.data && <Loading />}
      {history.data && <>
        <p className="small">Tính công từ ngày {history.data.effectiveDate} · {history.data.pinConfigured ? 'Đã đặt PIN' : 'Chưa đặt PIN'}</p>
        {history.data.rows.length === 0 ? <p>Chưa có ca trong tháng.</p> : <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Ngày</th><th>Chi nhánh</th><th>Ca</th><th>Giờ vào</th><th>Giờ ra</th><th>Trạng thái</th></tr></thead>
            <tbody>{history.data.rows.map((row) => <tr key={row.shiftId}>
              <td>{row.date}</td><td>{row.branchName}</td><td>{row.startTime}–{row.endTime}</td>
              <td>{row.checkedInAt ? dateTime(row.checkedInAt) : '—'}</td><td>{row.checkedOutAt ? dateTime(row.checkedOutAt) : '—'}</td>
              <td>{ATTENDANCE_STATUS[row.status]}{row.late && ' · Đi muộn'}{row.early && ' · Về sớm'}</td>
            </tr>)}</tbody>
          </table>
        </div>}
      </>}
      <div className="row">
        <button type="button" className="btn btn-outline" disabled={qrAction.busy} onClick={() => void showQr(false)}>Tạo QR vào ca</button>
        <button type="button" className="btn btn-outline" disabled={qrAction.busy} onClick={() => void showQr(true)}>Tạo QR ra ca</button>
      </div>
      <ErrorAlert error={qrAction.error} />
      {qr && <div className="stack">
        <p>Mã QR {qr.checkout ? 'ra ca' : 'vào ca'} có hiệu lực 60 giây. Đưa mã cho lễ tân quét tại quầy.</p>
        <img src={qr.image} width={320} height={320} style={{ maxWidth: '100%', height: 'auto' }} alt={qr.checkout ? 'Mã QR ra ca' : 'Mã QR vào ca'} />
      </div>}
      <form className="stack" onSubmit={setPersonalPin}>
        <Field label="Mật khẩu hiện tại"><input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Field label="PIN chấm công mới (6 chữ số)"><input className="input" type="password" inputMode="numeric" maxLength={6} pattern="[0-9]{6}" autoComplete="new-password" required value={pin} onChange={(e) => setPin(e.target.value)} /></Field>
        <ErrorAlert error={action.error} /><OkAlert message={action.message} />
        <div><button className="btn btn-outline" disabled={action.busy}>Lưu PIN cá nhân</button></div>
      </form>
    </section>
  );
}
