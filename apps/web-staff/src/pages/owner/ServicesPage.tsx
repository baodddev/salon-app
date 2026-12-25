import { ChangeEvent, FormEvent, useState } from 'react';
import { api } from '@salon/shared/api';
import { vnd } from '@salon/shared/format';
import { COMMISSION_MODE, EQUIPMENT_KIND, SERVICE_STATUS } from '../../lib/labels';
import { pct, useAction, useLoad } from '../../lib/util';
import { useProducts, useServices } from '../../lib/data';
import type { Service, ServiceMaterialLine } from '../../lib/types';
import { Modal } from '../../components/Overlay';
import { ErrorAlert, Field, Loading, OkAlert, PageHead, StatusBadge } from '../../components/ui';

export function ServicesPage() {
  const services = useServices(true);
  const [editing, setEditing] = useState<Service | 'new' | null>(null);
  const [bomFor, setBomFor] = useState<Service | null>(null);
  return (
    <div className="page stack">
      <PageHead title="Dịch vụ & giá" actions={<button type="button" className="btn btn-gold" onClick={() => setEditing('new')}>+ Thêm dịch vụ</button>} />
      <ErrorAlert error={services.error} />
      {services.loading && !services.data && <Loading />}
      {services.data && (
        <div className="card flush table-wrap">
          <table className="table">
            <thead>
              <tr><th>Mã</th><th>Dịch vụ</th><th>Nhóm</th><th className="num">Giá</th><th className="num">Thời lượng</th><th>Hoa hồng</th><th>Yêu cầu &amp; chu kỳ</th><th>Trạng thái</th><th><span className="sr-only">Sửa</span></th></tr>
            </thead>
            <tbody>
              {services.data.map((s) => (
                <tr key={s.id}>
                  <td className="small">{s.code}</td>
                  <td>{s.name}</td>
                  <td className="small">{s.category}</td>
                  <td className="num">{s.priceFrom ? 'Từ ' : ''}{vnd(s.basePrice)}</td>
                  <td className="num">
                    {s.durationMinutes}′
                    {(s.processingDurationMin ?? 0) > 0 && (
                      <div className="muted small">Chờ thuốc {s.processingStartMin ?? 0}′+{s.processingDurationMin}′</div>
                    )}
                  </td>
                  <td className="small">
                    Quỹ {pct(s.commissionRate)} · {s.commissionMode === 'PERCENT_SPLIT' ? `thợ chính ${pct(s.leadShare)}` : `thợ phụ ${vnd(s.assistantFixedFee)}`}
                  </td>
                  <td className="small">
                    {[
                      s.needsAssistant && 'Cần thợ phụ',
                      s.requiredEquipment && `Cần ${(EQUIPMENT_KIND[s.requiredEquipment] ?? s.requiredEquipment).toLowerCase()}`,
                      s.depositRequired && 'Đặt cọc',
                      s.recallDays && `Nhắc quay lại ${s.recallDays} ngày`,
                    ].filter(Boolean).join(' · ') || '—'}
                  </td>
                  <td><StatusBadge map={SERVICE_STATUS} value={s.status} /></td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setBomFor(s)}>Vật tư</button>{' '}
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditing(s)}>Sửa</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="alert warn" style={{ margin: 0 }}>Giá mới chỉ áp dụng cho hóa đơn mới. Hóa đơn đã lập giữ nguyên giá cũ; mọi thay đổi giá được ghi nhật ký.</p>
      {editing && <ServiceForm svc={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); services.reload(); }} />}
      {bomFor && <ServiceMaterialsModal svc={bomFor} onClose={() => setBomFor(null)} />}
    </div>
  );
}

function ServiceForm({ svc, onClose, onDone }: { svc: Service | null; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({
    code: svc?.code ?? '',
    name: svc?.name ?? '',
    category: svc?.category ?? 'CẮT',
    audience: svc?.audience ?? 'ALL',
    basePrice: svc?.basePrice ?? 0,
    priceFrom: svc?.priceFrom ?? false,
    durationMinutes: svc?.durationMinutes ?? 30,
    status: svc?.status ?? 'ACTIVE',
    needsAssistant: svc?.needsAssistant ?? false,
    assistantMinutes: svc?.assistantMinutes ?? 0,
    processingStartMin: svc?.processingStartMin ?? 0,
    processingDurationMin: svc?.processingDurationMin ?? 0,
    recallDays: svc?.recallDays ?? '',
    commissionRate: svc?.commissionRate ?? 0.1,
    commissionMode: svc?.commissionMode ?? 'PERCENT_SPLIT',
    leadShare: svc?.leadShare ?? 0.7,
    assistantFixedFee: svc?.assistantFixedFee ?? 0,
    depositRequired: svc?.depositRequired ?? false,
    requiredEquipment: svc?.requiredEquipment ?? '',
    description: svc?.description ?? '',
  });
  const act = useAction();
  const num = (k: keyof typeof f) => (e: ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Number(e.target.value) });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const { code, ...rest } = f;
    const body = {
      ...rest,
      recallDays: f.recallDays === '' ? null : Number(f.recallDays),
      description: f.description || undefined,
      requiredEquipment: f.requiredEquipment || null,
    };
    const r = await act.run(() => (svc ? api(`/services/${svc.id}`, { method: 'PATCH', body }) : api('/services', { body: { code, ...body } })));
    if (r) onDone();
  }

  return (
    <Modal
      title={svc ? `Sửa "${svc.name}"` : 'Thêm dịch vụ'}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Hủy bỏ</button>
          <button type="submit" form="svc-form" className="btn btn-gold" disabled={act.busy}>Lưu</button>
        </>
      }
    >
      <form id="svc-form" className="stack" onSubmit={submit}>
        <div className="form-grid">
          {!svc && <Field label="Mã dịch vụ"><input className="input" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>}
          <Field label="Tên dịch vụ"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Nhóm"><input className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} /></Field>
          <Field label="Đối tượng">
            <select className="input" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value as Service['audience'] })}>
              <option value="ALL">Tất cả</option><option value="LONG">Tóc dài / nữ</option><option value="SHORT">Tóc ngắn / nam</option>
            </select>
          </Field>
          <Field label="Giá (₫)" hint={svc ? 'Giá mới chỉ áp dụng cho hóa đơn mới' : undefined}><input className="input" type="number" min={0} step={1000} value={f.basePrice} onChange={num('basePrice')} /></Field>
          <Field label="Thời lượng (phút)"><input className="input" type="number" min={5} step={5} value={f.durationMinutes} onChange={num('durationMinutes')} /></Field>
          <Field label="Trạng thái">
            <select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Service['status'] })}>
              {Object.entries(SERVICE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </Field>
          <Field label="Quỹ hoa hồng (% giá)"><input className="input" type="number" min={0} max={100} step={0.5} value={Math.round(f.commissionRate * 1000) / 10} onChange={(e) => setF({ ...f, commissionRate: Number(e.target.value) / 100 })} /></Field>
          <Field label="Cách chia cho thợ phụ">
            <select className="input" value={f.commissionMode} onChange={(e) => setF({ ...f, commissionMode: e.target.value as Service['commissionMode'] })}>
              {Object.entries(COMMISSION_MODE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          {f.commissionMode === 'PERCENT_SPLIT' ? (
            <Field label="Phần thợ chính trong quỹ (%)"><input className="input" type="number" min={0} max={100} step={5} value={Math.round(f.leadShare * 100)} onChange={(e) => setF({ ...f, leadShare: Number(e.target.value) / 100 })} /></Field>
          ) : (
            <Field label="Thù lao cố định mỗi thợ phụ (₫)"><input className="input" type="number" min={0} step={1000} value={f.assistantFixedFee} onChange={num('assistantFixedFee')} /></Field>
          )}
          <Field label="Thiết bị bắt buộc" hint="Hết máy dùng được (hỏng / bảo trì / đang bận) thì không nhận lịch (BR-14)">
            <select className="input" value={f.requiredEquipment} onChange={(e) => setF({ ...f, requiredEquipment: e.target.value })}>
              <option value="">Không cần</option>
              {Object.entries(EQUIPMENT_KIND).filter(([k]) => k !== 'KHAC').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          {f.needsAssistant && <Field label="Số phút cần thợ phụ (0 = toàn bộ)"><input className="input" type="number" min={0} step={5} value={f.assistantMinutes} onChange={num('assistantMinutes')} /></Field>}
          <Field label="Bắt đầu chờ ngấm thuốc (phút)" hint="Trong lúc chờ ngấm thuốc, thợ chính có thể xen kẽ nhận khách khác">
            <input className="input" type="number" min={0} step={5} value={f.processingStartMin} onChange={num('processingStartMin')} />
          </Field>
          <Field label="Độ dài chờ ngấm thuốc (phút)" hint="0 = không có khoảng chờ">
            <input className="input" type="number" min={0} step={5} value={f.processingDurationMin} onChange={num('processingDurationMin')} />
          </Field>
          <Field label="Chu kỳ nhắc khách quay lại (ngày)" hint="VD: 42 = 6 tuần dặm chân nhuộm">
            <input className="input" type="number" min={1} max={365} placeholder="Để trống nếu không nhắc" value={f.recallDays} onChange={(e) => setF({ ...f, recallDays: e.target.value })} />
          </Field>
        </div>
        <div className="row">
          <label className="check"><input type="checkbox" checked={f.priceFrom} onChange={(e) => setF({ ...f, priceFrom: e.target.checked })} /><span>Giá hiển thị “Từ …”</span></label>
          <label className="check"><input type="checkbox" checked={f.needsAssistant} onChange={(e) => setF({ ...f, needsAssistant: e.target.checked })} /><span>Cần thợ phụ</span></label>
          <label className="check"><input type="checkbox" checked={f.depositRequired} onChange={(e) => setF({ ...f, depositRequired: e.target.checked })} /><span>Bắt buộc đặt cọc</span></label>
        </div>
        <Field label="Mô tả"><textarea className="input" rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <ErrorAlert error={act.error} />
      </form>
    </Modal>
  );
}

function ServiceMaterialsModal({ svc, onClose }: { svc: Service; onClose: () => void }) {
  const existing = useLoad(() => api<ServiceMaterialLine[]>(`/services/${svc.id}/materials`), [svc.id]);
  const products = useProducts('MATERIAL');
  const [rows, setRows] = useState<{ productId: number; quantity: number; scalesWithHair: boolean }[] | null>(null);
  const act = useAction();

  const items = rows ?? (existing.data ?? []).map((m) => ({ productId: m.product.id, quantity: m.quantity, scalesWithHair: !!m.scalesWithHair }));

  function updateRow(idx: number, patch: Partial<{ productId: number; quantity: number; scalesWithHair: boolean }>) {
    const next = items.map((x, i) => (i === idx ? { ...x, ...patch } : x));
    setRows(next);
  }

  function addRow() {
    const available = (products.data ?? []).find((p) => !items.some((x) => x.productId === p.id));
    if (!available) return;
    setRows([...items, { productId: available.id, quantity: 1, scalesWithHair: true }]);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() => api(`/services/${svc.id}/materials`, { method: 'PUT', body: { materials: items } }), 'Đã lưu định mức vật tư');
    if (r) {
      setRows(null);
      existing.reload();
    }
  }

  return (
    <Modal
      title={`Định mức vật tư · ${svc.name}`}
      eyebrow="BOM động: đánh dấu vật tư nhân hệ số theo độ dài & độ dày tóc"
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Đóng</button>
          <button type="submit" form="bom-form" className="btn btn-gold" disabled={act.busy}>Lưu định mức</button>
        </>
      }
    >
      <form id="bom-form" className="stack" onSubmit={save}>
        <ErrorAlert error={existing.error ?? products.error ?? act.error} />
        <OkAlert message={act.message} />
        {(existing.loading || products.loading) && !existing.data && <Loading />}
        {items.length === 0 && <p className="muted small">Chưa gắn vật tư tiêu hao nào cho dịch vụ này.</p>}
        {items.map((row, idx) => (
          <div key={`${row.productId}-${idx}`} className="row" style={{ gap: 10, alignItems: 'center' }}>
            <select
              className="input grow"
              value={row.productId}
              onChange={(e) => updateRow(idx, { productId: Number(e.target.value) })}
            >
              {(products.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.unit})</option>
              ))}
            </select>
            <input
              className="input"
              style={{ width: 96 }}
              type="number"
              min={1}
              value={row.quantity}
              onChange={(e) => updateRow(idx, { quantity: Math.max(1, Number(e.target.value)) })}
            />
            <label className="check" style={{ whiteSpace: 'nowrap' }}>
              <input
                type="checkbox"
                checked={row.scalesWithHair}
                onChange={(e) => updateRow(idx, { scalesWithHair: e.target.checked })}
              />
              <span className="small">Theo tóc</span>
            </label>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRows(items.filter((_, i) => i !== idx))}>Xóa</button>
          </div>
        ))}
        <div>
          <button type="button" className="btn btn-outline btn-sm" onClick={addRow} disabled={!products.data?.length}>
            + Thêm dòng vật tư
          </button>
        </div>
      </form>
    </Modal>
  );
}
