import { useState, type FormEvent } from 'react';
import { api } from '@salon/shared/api';
import { date, todayVN, vnd } from '@salon/shared/format';
import { Modal } from '../../components/Overlay';
import { DatePicker } from '../../components/DatePicker';
import { Empty, ErrorAlert, Field, Loading, OkAlert, PageHead } from '../../components/ui';
import { BranchStatus, useStaffBranch, type Branch } from '../../layout/StaffLayout';
import { useServices } from '../../lib/data';
import type { BranchServiceOverride, Service } from '../../lib/types';
import { useAction, useLoad } from '../../lib/util';

type Editor = { mode: 'create' } | { mode: 'view' | 'edit' | 'deactivate' | 'reactivate'; branch: Branch };

export function BranchesPage() {
  const catalog = useStaffBranch();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [pricingBranch, setPricingBranch] = useState<Branch | null>(null);
  const [closedBranch, setClosedBranch] = useState<Branch | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  function saved(branch: Branch) {
    setEditor(null);
    setMessage(`Đã lưu chi nhánh ${branch.name} (${branch.code}).`);
    void catalog.reloadBranches();
  }

  return (
    <div className="page stack">
      <PageHead title="Chi nhánh" actions={<button type="button" className="btn btn-gold" disabled={catalog.loading || !!catalog.error} onClick={() => setEditor({ mode: 'create' })}>+ Thêm chi nhánh</button>} />
      <OkAlert message={message} />
      {(catalog.loading || catalog.error) && <BranchStatus {...catalog} />}
      {!catalog.loading && !catalog.error && !catalog.branches.length && <Empty>Chưa có chi nhánh.</Empty>}
      {!!catalog.branches.length && (
        <div className="card flush table-wrap">
          <table className="table">
            <thead><tr><th>Mã</th><th>Tên</th><th>Địa chỉ</th><th>Điện thoại</th><th>Giờ hoạt động</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
            <tbody>
              {catalog.branches.map((branch) => (
                <tr key={branch.id}>
                  <td>{branch.code}</td><td>{branch.name}</td><td>{branch.address}</td><td>{branch.phone ?? '—'}</td>
                  <td>{branch.openTime.slice(0, 5)}–{branch.closeTime.slice(0, 5)}</td>
                  <td>{branch.status === 'ACTIVE' ? 'Hoạt động' : 'Ngừng hoạt động'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setPricingBranch(branch)}>Giá dịch vụ</button>{' '}
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setClosedBranch(branch)}>Ngày nghỉ</button>{' '}
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditor({ mode: 'view', branch })}>Xem</button>{' '}
                    <button type="button" className="btn btn-outline btn-sm" disabled={catalog.loading || !!catalog.error} onClick={() => setEditor({ mode: 'edit', branch })}>Sửa</button>{' '}
                    {branch.status === 'ACTIVE' ? (
                      <button type="button" className="btn btn-outline btn-sm" disabled={catalog.loading || !!catalog.error} onClick={() => setEditor({ mode: 'deactivate', branch })}>Ngừng hoạt động</button>
                    ) : (
                      <button type="button" className="btn btn-gold btn-sm" disabled={catalog.loading || !!catalog.error} onClick={() => setEditor({ mode: 'reactivate', branch })}>Kích hoạt lại</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editor && <BranchEditor editor={editor} onClose={() => setEditor(null)} onSaved={saved} />}
      {pricingBranch && <BranchPricesModal branch={pricingBranch} onClose={() => setPricingBranch(null)} />}
      {closedBranch && <ClosedDaysModal branch={closedBranch} onClose={() => setClosedBranch(null)} />}
    </div>
  );
}

interface ClosedDayRow {
  id: number;
  date: string;
  reason: string;
}

function ClosedDaysModal({ branch, onClose }: { branch: Branch; onClose: () => void }) {
  const [includePast, setIncludePast] = useState(false);
  const [dayDate, setDayDate] = useState(todayVN());
  const [reason, setReason] = useState('');
  const days = useLoad(() => api<ClosedDayRow[]>('/closed-days', { query: { branchId: branch.id, includePast } }), [branch.id, includePast]);
  const act = useAction();

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!dayDate || !reason.trim()) return act.setError('Chọn ngày và nhập lý do nghỉ.');
    const res = await act.run(
      () => api<{ affectedAppointments?: unknown[] }>('/closed-days', { body: { date: dayDate, reason: reason.trim(), branchId: branch.id } }),
      (r) => `Đã thêm ngày nghỉ ${date(dayDate)}${r.affectedAppointments?.length ? ` (${r.affectedAppointments.length} lịch đã đặt bị ảnh hưởng)` : ''}.`,
    );
    if (res) { setReason(''); await days.reload(); }
  }

  async function remove(row: ClosedDayRow) {
    if (!window.confirm(`Bỏ ngày nghỉ ${date(row.date)} (${row.reason})?`)) return;
    const res = await act.run(() => api(`/closed-days/${row.id}`, { method: 'DELETE' }), `Đã bỏ ngày nghỉ ${date(row.date)}.`);
    if (res !== undefined) await days.reload();
  }

  return (
    <Modal title={`Ngày nghỉ · ${branch.name}`} onClose={onClose} footer={<button type="button" className="btn btn-outline" onClick={onClose}>Đóng</button>}>
      <div className="stack">
        <form className="stack" onSubmit={add}>
          <div className="form-grid">
            <Field label="Ngày nghỉ"><DatePicker value={dayDate} onChange={setDayDate} /></Field>
            <Field label="Lý do"><input className="input" required maxLength={200} placeholder="VD: Nghỉ Tết, bảo trì" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          </div>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <label className="check"><input type="checkbox" checked={includePast} onChange={(e) => setIncludePast(e.target.checked)} /><span>Hiện cả ngày đã qua</span></label>
            <button type="submit" className="btn btn-gold btn-sm" disabled={act.busy}>+ Thêm ngày nghỉ</button>
          </div>
        </form>
        <ErrorAlert error={act.error ?? days.error} />
        <OkAlert message={act.message} />
        {days.loading && !days.data ? <Loading /> : !(days.data ?? []).length ? <Empty>Chưa có ngày nghỉ nào.</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Ngày</th><th>Lý do</th><th><span className="sr-only">Xóa</span></th></tr></thead>
              <tbody>
                {(days.data ?? []).map((row) => (
                  <tr key={row.id}>
                    <td className="small" style={{ whiteSpace: 'nowrap' }}>{date(row.date)}</td>
                    <td>{row.reason}</td>
                    <td><button type="button" className="btn btn-outline btn-sm" disabled={act.busy} onClick={() => void remove(row)}>Xóa</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}

function BranchEditor({ editor, onClose, onSaved }: { editor: Editor; onClose: () => void; onSaved: (branch: Branch) => void }) {
  const branch = 'branch' in editor ? editor.branch : null;
  const [form, setForm] = useState({
    name: branch?.name ?? '',
    address: branch?.address ?? '',
    phone: branch?.phone ?? '',
    openTime: branch?.openTime.slice(0, 5) ?? '08:00',
    closeTime: branch?.closeTime.slice(0, 5) ?? '20:00',
  });
  const act = useAction();
  const view = editor.mode === 'view';
  const deactivate = editor.mode === 'deactivate';
  const reactivate = editor.mode === 'reactivate';
  const statusOnly = deactivate || reactivate;
  const close = () => { if (!act.busy) onClose(); };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (view || act.busy) return;
    const name = form.name.trim();
    const address = form.address.trim();
    const phone = form.phone.trim();
    const { openTime, closeTime } = form;
    let body: Partial<Branch>;
    if (statusOnly) {
      body = { status: reactivate ? 'ACTIVE' : 'INACTIVE' };
    } else {
      if (!name || name.length > 120) return act.setError('Nhập tên chi nhánh tối đa 120 ký tự.');
      if (!address || address.length > 200) return act.setError('Nhập địa chỉ tối đa 200 ký tự.');
      if (phone && !/^(?!0+$)0\d{9,10}$/.test(phone)) return act.setError('Số điện thoại không hợp lệ.');
      if (!openTime || !closeTime || closeTime <= openTime) return act.setError('Giờ đóng cửa phải sau giờ mở cửa.');
      body = branch ? {} : { name, address, openTime, closeTime, phone: phone || undefined };
      if (branch) {
        if (name !== branch.name) body.name = name;
        if (address !== branch.address) body.address = address;
        if ((phone || null) !== branch.phone) body.phone = phone || null;
        if (openTime !== branch.openTime.slice(0, 5)) body.openTime = openTime;
        if (closeTime !== branch.closeTime.slice(0, 5)) body.closeTime = closeTime;
        if (!Object.keys(body).length) return onClose();
      }
    }
    const saved = await act.run(() => branch
      ? api<Branch>(`/branches/${branch.id}`, { method: 'PATCH', body })
      : api<Branch>('/branches', { body }));
    if (saved) onSaved(saved);
  }

  return (
    <Modal title={reactivate ? 'Kích hoạt lại chi nhánh' : deactivate ? 'Ngừng hoạt động' : view ? 'Chi tiết chi nhánh' : branch ? 'Sửa chi nhánh' : 'Thêm chi nhánh'} onClose={close}
      footer={<>
        <button type="button" className="btn btn-outline" disabled={act.busy} onClick={close}>{view ? 'Đóng' : 'Hủy'}</button>
        {!view && <button type="submit" form="branch-form" className="btn btn-gold" disabled={act.busy}>{reactivate ? 'Kích hoạt lại' : deactivate ? 'Ngừng hoạt động' : 'Lưu'}</button>}
      </>}>
      <form id="branch-form" className="stack" onSubmit={submit}>
        {branch && <p>{branch.code} · {branch.name} · {branch.status === 'ACTIVE' ? 'Hoạt động' : 'Ngừng hoạt động'}</p>}
        {reactivate ? <p>Xác nhận kích hoạt lại chi nhánh này để nhận lịch và hiển thị trên trang đặt lịch?</p> : deactivate ? <p>Xác nhận ngừng hoạt động chi nhánh này?</p> : (
          <div className="form-grid">
            <Field label="Tên"><input className="input" required maxLength={120} readOnly={view} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Địa chỉ"><input className="input" required maxLength={200} readOnly={view} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
            <Field label="Điện thoại"><input className="input" type="tel" readOnly={view} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            <Field label="Giờ mở cửa"><input className="input" type="time" required readOnly={view} value={form.openTime} onChange={(e) => setForm({ ...form, openTime: e.target.value })} /></Field>
            <Field label="Giờ đóng cửa"><input className="input" type="time" required readOnly={view} value={form.closeTime} onChange={(e) => setForm({ ...form, closeTime: e.target.value })} /></Field>
          </div>
        )}
        <ErrorAlert error={act.error} />
      </form>
    </Modal>
  );
}

function BranchPricesModal({ branch, onClose }: { branch: Branch; onClose: () => void }) {
  const services = useServices(true);
  const overrides = useLoad(() => api<BranchServiceOverride[]>(`/branches/${branch.id}/service-prices`), [branch.id]);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const act = useAction();

  const ovMap = new Map((overrides.data ?? []).map((o) => [o.service.id, o]));

  async function saveRow(svc: Service, price: number | null, active: boolean) {
    const r = await act.run(
      () => api(`/branches/${branch.id}/service-prices/${svc.id}`, { method: 'PUT', body: { price, active } }),
      `Đã cập nhật "${svc.name}" tại ${branch.name}`,
    );
    if (r) {
      setDrafts((d) => {
        const next = { ...d };
        delete next[svc.id];
        return next;
      });
      overrides.reload();
    }
  }

  async function resetRow(svc: Service) {
    const r = await act.run(
      () => api(`/branches/${branch.id}/service-prices/${svc.id}`, { method: 'DELETE' }),
      `Đã đưa "${svc.name}" về giá gốc`,
    );
    if (r) {
      setDrafts((d) => {
        const next = { ...d };
        delete next[svc.id];
        return next;
      });
      overrides.reload();
    }
  }

  return (
    <Modal title={`Bảng giá dịch vụ · ${branch.name}`} eyebrow="Để trống giá riêng để dùng giá gốc hệ thống" wide onClose={onClose} footer={<button type="button" className="btn btn-outline" onClick={onClose}>Đóng</button>}>
      <div className="stack">
        <ErrorAlert error={services.error ?? overrides.error ?? act.error} />
        <OkAlert message={act.message} />
        {(services.loading || overrides.loading) && !services.data && <Loading />}
        {services.data && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Dịch vụ</th><th className="num">Giá gốc</th><th className="num">Giá riêng (₫)</th><th>Mở bán</th><th>Thao tác</th></tr>
              </thead>
              <tbody>
                {services.data.map((svc) => {
                  const ov = ovMap.get(svc.id);
                  const val = drafts[svc.id] ?? (ov?.price != null ? String(ov.price) : '');
                  const active = ov ? ov.active : true;
                  return (
                    <tr key={svc.id}>
                      <td>{svc.name}</td>
                      <td className="num muted small">{vnd(svc.basePrice)}</td>
                      <td className="num">
                        <input
                          className="input"
                          style={{ width: 120, textAlign: 'right' }}
                          type="number"
                          min={0}
                          step={5000}
                          placeholder={String(svc.basePrice)}
                          value={val}
                          onChange={(e) => setDrafts((d) => ({ ...d, [svc.id]: e.target.value }))}
                        />
                      </td>
                      <td>
                        <label className="check">
                          <input type="checkbox" checked={active} disabled={act.busy} onChange={(e) => void saveRow(svc, val.trim() === '' ? null : Number(val), e.target.checked)} />
                          <span className="small">{active ? 'Bán' : 'Tạm ngưng'}</span>
                        </label>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          className="btn btn-gold btn-sm"
                          disabled={act.busy}
                          onClick={() => void saveRow(svc, val.trim() === '' ? null : Number(val), active)}
                        >
                          Lưu
                        </button>{' '}
                        {ov && (
                          <button type="button" className="btn btn-ghost btn-sm" disabled={act.busy} onClick={() => void resetRow(svc)}>
                            Về gốc
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}
