import { FormEvent, useState } from 'react';
import { api } from '@salon/shared/api';
import { date, todayVN, vnd } from '@salon/shared/format';
import { useAction, useLoad } from '../../lib/util';
import { useServices } from '../../lib/data';
import { useStaffBranch } from '../../layout/StaffLayout';
import type { Promotion, Service } from '../../lib/types';
import { Modal } from '../../components/Overlay';
import { Empty, ErrorAlert, Field, Loading, OkAlert, PageHead, Section } from '../../components/ui';
import { DatePicker } from '../../components/DatePicker';

interface PackageRow {
  id: number;
  name: string;
  service: Service;
  sessions: number;
  price: number;
  validDays: number;
  active: boolean;
}

interface VoucherRow {
  id: number;
  code: string;
  value: number;
  expiresOn: string;
  note: string | null;
  active: boolean;
  invoiceId: number | null;
}

export function PromotionsPage() {
  const list = useLoad(() => api<Promotion[]>('/promotions'));
  const [editing, setEditing] = useState<Promotion | 'new' | null>(null);
  return (
    <div className="page stack">
      <PageHead title="Khuyến mãi" sub="Hóa đơn tự áp dụng khuyến mãi tốt nhất mà khách đủ điều kiện." actions={<button type="button" className="btn btn-gold" onClick={() => setEditing('new')}>+ Thêm khuyến mãi</button>} />
      <ErrorAlert error={list.error} />
      {list.loading && !list.data && <Loading />}
      {list.data && (
        <div className="card flush table-wrap">
          <table className="table">
            <thead><tr><th>Tên</th><th>Mức giảm</th><th>Chi nhánh</th><th>Điều kiện</th><th>Thời gian</th><th>Trạng thái</th><th><span className="sr-only">Sửa</span></th></tr></thead>
            <tbody>
              {list.data.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td className="num">{p.type === 'PERCENT' ? `${p.value}%` : vnd(p.value)}</td>
                  <td className="small">{p.branch ? p.branch.name : <span className="muted">Toàn hệ thống</span>}</td>
                  <td className="small">{[p.memberOnly && 'Thành viên', p.firstVisitOnly && 'Lần đầu', p.serviceCategory && `Nhóm ${p.serviceCategory}`].filter(Boolean).join(' · ') || 'Mọi khách'}</td>
                  <td className="small">{p.startDate ? date(p.startDate) : '…'} – {p.endDate ? date(p.endDate) : '…'}</td>
                  <td>{p.active ? <span className="badge ok">Đang chạy</span> : <span className="badge neutral">Tắt</span>}</td>
                  <td><button type="button" className="btn btn-outline btn-sm" onClick={() => setEditing(p)}>Sửa</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <PromoForm p={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); list.reload(); }} />}
      <PackagesSection />
      <VouchersSection />
    </div>
  );
}

function PackagesSection() {
  const list = useLoad(() => api<PackageRow[]>('/packages'));
  const services = useServices(true);
  const [editing, setEditing] = useState<PackageRow | 'new' | null>(null);
  return (
    <Section title="Gói dịch vụ trả trước" actions={<button type="button" className="btn btn-gold btn-sm" onClick={() => setEditing('new')}>+ Thêm gói</button>}>
      <ErrorAlert error={list.error} />
      {list.loading && !list.data ? <Loading /> : !(list.data ?? []).length ? <Empty>Chưa có gói dịch vụ nào.</Empty> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Tên gói</th><th>Dịch vụ</th><th className="num">Số lần</th><th className="num">Giá</th><th className="num">Hạn (ngày)</th><th>Trạng thái</th><th><span className="sr-only">Sửa</span></th></tr></thead>
            <tbody>
              {(list.data ?? []).map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td className="small">{p.service?.name ?? '—'}</td>
                  <td className="num">{p.sessions}</td>
                  <td className="num">{vnd(p.price)}</td>
                  <td className="num">{p.validDays}</td>
                  <td>{p.active ? <span className="badge ok">Đang bán</span> : <span className="badge neutral">Ngừng bán</span>}</td>
                  <td><button type="button" className="btn btn-outline btn-sm" onClick={() => setEditing(p)}>Sửa</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <PackageForm p={editing === 'new' ? null : editing} services={services.data ?? []} onClose={() => setEditing(null)} onDone={() => { setEditing(null); list.reload(); }} />}
    </Section>
  );
}

function PackageForm({ p, services, onClose, onDone }: { p: PackageRow | null; services: Service[]; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({
    name: p?.name ?? '',
    serviceId: p?.service?.id ?? services[0]?.id ?? 0,
    sessions: p?.sessions ?? 5,
    price: p?.price ?? 0,
    validDays: p?.validDays ?? 180,
    active: p?.active ?? true,
  });
  const act = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) return act.setError('Nhập tên gói dịch vụ');
    if (!f.serviceId) return act.setError('Chọn dịch vụ áp dụng');
    const r = await act.run(() => (p ? api(`/packages/${p.id}`, { method: 'PATCH', body: f }) : api('/packages', { body: f })));
    if (r) onDone();
  }
  return (
    <Modal title={p ? `Sửa gói "${p.name}"` : 'Thêm gói dịch vụ'} onClose={onClose} footer={<><button type="button" className="btn btn-outline" onClick={onClose}>Hủy bỏ</button><button type="submit" form="pkg-form" className="btn btn-gold" disabled={act.busy}>Lưu</button></>}>
      <form id="pkg-form" className="stack" onSubmit={submit}>
        <Field label="Tên gói"><input className="input" required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <div className="form-grid">
          <Field label="Dịch vụ">
            <select className="input" value={f.serviceId} onChange={(e) => setF({ ...f, serviceId: Number(e.target.value) })}>
              <option value={0}>Chọn dịch vụ</option>
              {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Số lần"><input className="input" type="number" min={1} value={f.sessions} onChange={(e) => setF({ ...f, sessions: Number(e.target.value) })} /></Field>
          <Field label="Giá bán (₫)"><input className="input" type="number" min={0} step={1000} value={f.price} onChange={(e) => setF({ ...f, price: Number(e.target.value) })} /></Field>
          <Field label="Hạn dùng (ngày)"><input className="input" type="number" min={1} max={3650} value={f.validDays} onChange={(e) => setF({ ...f, validDays: Number(e.target.value) })} /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /><span>Đang bán</span></label>
        <ErrorAlert error={act.error} />
      </form>
    </Modal>
  );
}

function VouchersSection() {
  const list = useLoad(() => api<VoucherRow[]>('/vouchers'));
  const [creating, setCreating] = useState(false);
  const [value, setValue] = useState(100000);
  const [expiresOn, setExpiresOn] = useState(todayVN());
  const [note, setNote] = useState('');
  const act = useAction();

  async function issue(e: FormEvent) {
    e.preventDefault();
    if (value < 1000) return act.setError('Mệnh giá tối thiểu 1.000 ₫');
    const r = await act.run(() => api<VoucherRow>('/vouchers', { body: { value, expiresOn, note: note.trim() || undefined } }), (v) => `Đã phát hành voucher ${v.code}.`);
    if (r) { setCreating(false); setNote(''); list.reload(); }
  }

  async function cancelVoucher(v: VoucherRow) {
    if (!window.confirm(`Vô hiệu hóa voucher ${v.code}?`)) return;
    const r = await act.run(() => api(`/vouchers/${v.id}/cancel`, { method: 'PATCH' }), `Đã vô hiệu hóa voucher ${v.code}.`);
    if (r) list.reload();
  }

  return (
    <Section title="Voucher quà tặng" actions={<button type="button" className="btn btn-gold btn-sm" onClick={() => setCreating(true)}>+ Phát hành voucher</button>}>
      <ErrorAlert error={act.error ?? list.error} />
      <OkAlert message={act.message} />
      {list.loading && !list.data ? <Loading /> : !(list.data ?? []).length ? <Empty>Chưa có voucher nào.</Empty> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Mã</th><th className="num">Mệnh giá</th><th>Hạn dùng</th><th>Ghi chú</th><th>Trạng thái</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {(list.data ?? []).map((v) => (
                <tr key={v.id}>
                  <td className="small"><strong>{v.code}</strong></td>
                  <td className="num">{vnd(v.value)}</td>
                  <td className="small">{date(v.expiresOn)}</td>
                  <td className="small muted">{v.note ?? '—'}</td>
                  <td>
                    {v.invoiceId ? <span className="badge info">Đã dùng</span> : !v.active ? <span className="badge neutral">Đã hủy</span> : <span className="badge ok">Còn hiệu lực</span>}
                  </td>
                  <td>
                    {v.active && !v.invoiceId && (
                      <button type="button" className="btn btn-outline btn-sm" disabled={act.busy} onClick={() => void cancelVoucher(v)}>Hủy</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && (
        <Modal title="Phát hành voucher" onClose={() => setCreating(false)} footer={<><button type="button" className="btn btn-outline" onClick={() => setCreating(false)}>Hủy bỏ</button><button type="submit" form="voucher-form" className="btn btn-gold" disabled={act.busy}>Phát hành</button></>}>
          <form id="voucher-form" className="stack" onSubmit={issue}>
            <div className="form-grid">
              <Field label="Mệnh giá (₫)"><input className="input" type="number" min={1000} step={1000} required value={value} onChange={(e) => setValue(Number(e.target.value))} /></Field>
              <Field label="Hạn dùng"><DatePicker min={todayVN()} value={expiresOn} onChange={setExpiresOn} /></Field>
            </div>
            <Field label="Ghi chú"><input className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <ErrorAlert error={act.error} />
          </form>
        </Modal>
      )}
    </Section>
  );
}

function PromoForm({ p, onClose, onDone }: { p: Promotion | null; onClose: () => void; onDone: () => void }) {
  const { branches } = useStaffBranch();
  const [f, setF] = useState({
    name: p?.name ?? '',
    type: p?.type ?? 'PERCENT',
    value: p?.value ?? 10,
    memberOnly: p?.memberOnly ?? true,
    firstVisitOnly: p?.firstVisitOnly ?? false,
    serviceCategory: p?.serviceCategory ?? '',
    branchId: p?.branch?.id ? String(p.branch.id) : '',
    startDate: p?.startDate ?? '',
    endDate: p?.endDate ?? '',
    active: p?.active ?? true,
  });
  const act = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) return act.setError('Nhập tên khuyến mãi');
    const body = {
      ...f,
      serviceCategory: f.serviceCategory || null,
      branchId: f.branchId ? Number(f.branchId) : null,
      startDate: f.startDate || null,
      endDate: f.endDate || null,
    };
    const r = await act.run(() => (p ? api(`/promotions/${p.id}`, { method: 'PATCH', body }) : api('/promotions', { body })));
    if (r) onDone();
  }
  return (
    <Modal title={p ? `Sửa "${p.name}"` : 'Thêm khuyến mãi'} onClose={onClose} footer={<><button type="button" className="btn btn-outline" onClick={onClose}>Hủy bỏ</button><button type="submit" form="promo-form" className="btn btn-gold" disabled={act.busy}>Lưu</button></>}>
      <form id="promo-form" className="stack" onSubmit={submit}>
        <Field label="Tên"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <div className="form-grid">
          <Field label="Loại">
            <select className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as Promotion['type'] })}>
              <option value="PERCENT">Giảm theo %</option><option value="AMOUNT">Giảm số tiền</option>
            </select>
          </Field>
          <Field label={f.type === 'PERCENT' ? 'Mức giảm (%)' : 'Mức giảm (₫)'}><input className="input" type="number" min={0} value={f.value} onChange={(e) => setF({ ...f, value: Number(e.target.value) })} /></Field>
          <Field label="Từ ngày"><DatePicker value={f.startDate} max={f.endDate || undefined} rangeStart={f.startDate} rangeEnd={f.endDate} onChange={(v) => setF({ ...f, startDate: v })} /></Field>
          <Field label="Đến ngày"><DatePicker value={f.endDate} min={f.startDate || undefined} rangeStart={f.startDate} rangeEnd={f.endDate} onChange={(v) => setF({ ...f, endDate: v })} /></Field>
          <Field label="Chỉ nhóm dịch vụ (để trống = tất cả)"><input className="input" value={f.serviceCategory} onChange={(e) => setF({ ...f, serviceCategory: e.target.value })} /></Field>
          <Field label="Chi nhánh áp dụng">
            <select className="input" value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value })}>
              <option value="">Toàn hệ thống</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
        </div>
        <div className="row">
          <label className="check"><input type="checkbox" checked={f.memberOnly} onChange={(e) => setF({ ...f, memberOnly: e.target.checked })} /><span>Chỉ thành viên</span></label>
          <label className="check"><input type="checkbox" checked={f.firstVisitOnly} onChange={(e) => setF({ ...f, firstVisitOnly: e.target.checked })} /><span>Chỉ lần đầu</span></label>
          <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /><span>Đang chạy</span></label>
        </div>
        <ErrorAlert error={act.error} />
      </form>
    </Modal>
  );
}
