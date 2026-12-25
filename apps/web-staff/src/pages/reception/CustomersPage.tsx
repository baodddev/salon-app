import { FormEvent, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { APPOINTMENT_STATUS, date, dateTime, vnd } from '@salon/shared/format';
import { useAuth } from '@salon/shared/auth';
import { HAIR_LENGTH_LABEL, HAIR_THICKNESS_LABEL } from '../../lib/labels';
import { useAction, useLoad } from '../../lib/util';
import type { Appointment, Consultation, Customer, HairFormulaRecord, HairLength, HairThickness } from '../../lib/types';
import { ConsultationTable } from '../ConsultationsPage';
import { Modal } from '../../components/Overlay';
import { Empty, ErrorAlert, Field, Loading, OkAlert, PageHead, StatusBadge } from '../../components/ui';
import { DatePicker } from '../../components/DatePicker';

interface Detail {
  customer: Customer;
  appointments: Appointment[];
  invoices: { id: number; code: string; paidAt: string; total: number; items: { description: string; unitPrice: number; quantity: number }[]; stylists: string[] }[];
}

export function CustomersPage() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [selected, setSelected] = useState<number | null>(params.get('id') ? Number(params.get('id')) : null);
  const [creating, setCreating] = useState(false);
  const term = params.get('q') ?? '';
  const list = useLoad(() => api<Customer[]>('/customers', { query: { q: term || undefined } }), [term]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (q !== term) setParams(q ? { q } : {}, { replace: true });
    }, 300);
    return () => clearTimeout(t);
  }, [q, term, setParams]);

  const customers = (list.data ?? []).filter((c) => c.phone !== '0000000000');

  return (
    <div className="page stack">
      <PageHead
        title="Khách hàng"
        sub="Hồ sơ, ghi chú tóc / công thức màu (chỉ nội bộ), lịch sử đặt lịch và hóa đơn."
        actions={
          <button type="button" className="btn btn-gold" onClick={() => setCreating(true)}>
            + Thêm khách
          </button>
        }
      />
      <div className="master-detail">
        <section className="card stack" aria-label="Danh sách khách">
          <label className="field">
            <span>Tìm theo tên, SĐT hoặc mã khách</span>
            <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="VD: 0988 hoặc Lan" />
          </label>
          <ErrorAlert error={list.error} />
          {list.loading && !list.data && <Loading />}
          {list.data && customers.length === 0 && <Empty>Không tìm thấy khách phù hợp.</Empty>}
          <ul className="select-list">
            {customers.map((c) => (
              <li key={c.id}>
                <button type="button" className="select-item" aria-current={selected === c.id} onClick={() => setSelected(c.id)}>
                  <span className="row" style={{ gap: 8 }}>
                    <strong>{c.fullName}</strong>
                    {c.isMember && <span className="badge gold">Thành viên</span>}
                    {c.noShowCount > 0 && <span className="badge bad">Vắng {c.noShowCount}</span>}
                  </span>
                  <span className="muted small">
                    {c.phone} · {c.code}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        {selected ? <CustomerDetail key={selected} id={selected} onSaved={() => list.reload()} /> : <Empty>Chọn một khách để xem hồ sơ.</Empty>}
      </div>
      {creating && (
        <CreateCustomer
          onClose={() => setCreating(false)}
          onDone={(c) => {
            setCreating(false);
            list.reload();
            setSelected(c.id);
          }}
        />
      )}
    </div>
  );
}

function CustomerDetail({ id, onSaved }: { id: number; onSaved: () => void }) {
  const d = useLoad(() => api<Detail>(`/customers/${id}`), [id]);
  const consults = useLoad(() => api<Consultation[]>('/consultations', { query: { customerId: id } }), [id]);
  const [notes, setNotes] = useState('');
  const [form, setForm] = useState({ fullName: '', phone: '', birthDate: '' });
  const act = useAction();
  useEffect(() => {
    if (d.data) {
      setNotes(d.data.customer.hairNotes ?? '');
      setForm({ fullName: d.data.customer.fullName, phone: d.data.customer.phone, birthDate: d.data.customer.birthDate ?? '' });
    }
  }, [d.data]);
  if (d.loading && !d.data) return <Loading />;
  if (!d.data) return <ErrorAlert error={d.error} />;
  const c = d.data.customer;

  async function save(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(
      () => api<Customer>(`/customers/${id}`, { method: 'PATCH', body: { fullName: form.fullName, phone: form.phone, birthDate: form.birthDate || undefined, hairNotes: notes } }),
      'Đã lưu hồ sơ khách',
    );
    if (r) {
      d.reload();
      onSaved();
    }
  }

  return (
    <section className="stack" aria-label={`Hồ sơ ${c.fullName}`}>
      <div className="card stack">
        <div className="spread">
          <div className="stack" style={{ gap: 2 }}>
            <span className="eyebrow">{c.code}</span>
            <h2 className="section-title">{c.fullName}</h2>
          </div>
          <div className="row">
            {c.isMember && <span className="badge gold">Thành viên</span>}
            {c.noShowCount > 0 ? <span className="badge bad">Vắng mặt {c.noShowCount} lần</span> : <span className="badge ok">Chưa vắng lần nào</span>}
          </div>
        </div>
        <div className="row small muted">
          <span>{c.visitCount} lượt đến</span>
          {c.lastVisitAt && <span>· lần cuối {date(c.lastVisitAt)}</span>}
          {typeof c.annualSpend === 'number' && <span>· chi tiêu năm nay {vnd(c.annualSpend)}</span>}
          {typeof c.loyaltyPoints === 'number' && <span>· {c.loyaltyPoints} điểm</span>}
          {c.pointsExpireAt && <span>· hết hạn {date(c.pointsExpireAt)}</span>}
        </div>
        {c.noShowCount >= 2 && <div className="alert warn">Khách đã vắng mặt nhiều lần — lịch mới cần đặt cọc.</div>}
        <form className="stack" onSubmit={save}>
          <div className="form-grid">
            <Field label="Họ tên">
              <input className="input" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </Field>
            <Field label="Số điện thoại">
              <input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
            <Field label="Ngày sinh">
              <DatePicker allowClear placeholder="Chọn ngày sinh" value={form.birthDate} onChange={(v) => setForm({ ...form, birthDate: v })} />
            </Field>
          </div>
          <Field label="Ghi chú tóc / công thức màu (chỉ nội bộ)">
            <textarea className="input" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="VD: Chân tóc 6.1 + 7.0 (1:1), oxy 6%, 35 phút" />
          </Field>
          <ErrorAlert error={act.error} />
          <OkAlert message={act.message} />
          <div>
            <button type="submit" className="btn btn-gold btn-sm" disabled={act.busy}>
              Lưu hồ sơ
            </button>
          </div>
        </form>
      </div>

      <HairFormulaSection customerId={id} />

      <div className="card stack">
        <h3 className="step-title">Lịch hẹn ({d.data.appointments.length})</h3>
        {d.data.appointments.length === 0 ? (
          <p className="muted small">Chưa có lịch hẹn.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Mã</th><th>Thời gian</th><th>Dịch vụ</th><th>Trạng thái</th></tr>
              </thead>
              <tbody>
                {d.data.appointments.map((a) => (
                  <tr key={a.id}>
                    <td>{a.code}</td>
                    <td>{dateTime(a.startAt)}</td>
                    <td className="small">{a.items.map((i) => `${i.service.name} (${i.leadStylist.fullName})`).join(', ')}</td>
                    <td><StatusBadge map={APPOINTMENT_STATUS} value={a.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="stack">
        <h3 className="step-title">Lịch sử tư vấn ({consults.data?.length ?? 0})</h3>
        {consults.data?.length ? <ConsultationTable items={consults.data} /> : <p className="muted small">Chưa có phiên tư vấn.</p>}
      </div>

      <div className="card stack">
        <h3 className="step-title">Hóa đơn đã thanh toán ({d.data.invoices.length})</h3>
        {d.data.invoices.length === 0 ? (
          <p className="muted small">Chưa có hóa đơn.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Mã</th><th>Ngày</th><th>Nội dung</th><th>Thợ</th><th className="num">Tổng</th></tr>
              </thead>
              <tbody>
                {d.data.invoices.map((i) => (
                  <tr key={i.id}>
                    <td>{i.code}</td>
                    <td>{i.paidAt ? date(i.paidAt) : '—'}</td>
                    <td className="small">{i.items.map((x) => x.description).join(', ')}</td>
                    <td className="small">{i.stylists.join(', ')}</td>
                    <td className="num">{vnd(i.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

function CreateCustomer({ onClose, onDone }: { onClose: () => void; onDone: (c: Customer) => void }) {
  const [form, setForm] = useState({ fullName: '', phone: '', birthDate: '', hairNotes: '' });
  const act = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() =>
      api<Customer>('/customers', { body: { fullName: form.fullName.trim(), phone: form.phone.trim(), birthDate: form.birthDate || undefined, hairNotes: form.hairNotes || undefined } }),
    );
    if (r) onDone(r);
  }
  return (
    <Modal
      title="Thêm khách hàng"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Hủy bỏ</button>
          <button type="submit" form="new-cus" className="btn btn-gold" disabled={act.busy}>Lưu</button>
        </>
      }
    >
      <form id="new-cus" className="stack" onSubmit={submit}>
        <Field label="Họ tên"><input className="input" required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></Field>
        <Field label="Số điện thoại"><input className="input" required inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
        <Field label="Ngày sinh (không bắt buộc)"><DatePicker allowClear placeholder="Chọn ngày sinh" value={form.birthDate} onChange={(v) => setForm({ ...form, birthDate: v })} /></Field>
        <Field label="Ghi chú tóc"><textarea className="input" rows={2} value={form.hairNotes} onChange={(e) => setForm({ ...form, hairNotes: e.target.value })} /></Field>
        <ErrorAlert error={act.error} />
      </form>
    </Modal>
  );
}

function HairFormulaSection({ customerId }: { customerId: number }) {
  const { user } = useAuth();
  const canDelete = user?.role === 'OWNER' || user?.role === 'BRANCH_MANAGER';
  const formulas = useLoad(() => api<HairFormulaRecord[]>(`/customers/${customerId}/hair-formulas`), [customerId]);
  const [adding, setAdding] = useState(false);
  const act = useAction();

  async function remove(fid: number) {
    const r = await act.run(() => api(`/customers/${customerId}/hair-formulas/${fid}`, { method: 'DELETE' }), 'Đã xóa công thức tóc');
    if (r) formulas.reload();
  }

  return (
    <div className="card stack">
      <div className="spread">
        <h3 className="step-title">Hồ sơ công thức màu &amp; hóa chất ({formulas.data?.length ?? 0})</h3>
        <button type="button" className="btn btn-gold btn-sm" onClick={() => setAdding(true)}>+ Ghi công thức</button>
      </div>
      <ErrorAlert error={formulas.error ?? act.error} />
      <OkAlert message={act.message} />
      {formulas.loading && !formulas.data && <Loading />}
      {formulas.data && formulas.data.length === 0 && (
        <p className="muted small">Chưa có công thức kỹ thuật nào. Ghi lại nền tóc, màu pha và lưu ý dị ứng để thợ &amp; AI tra cứu.</p>
      )}
      {formulas.data && formulas.data.length > 0 && (
        <div className="stack" style={{ gap: 10 }}>
          {formulas.data.map((rec) => (
            <div key={rec.id} className="subpanel stack" style={{ gap: 6 }}>
              <div className="spread">
                <div className="row" style={{ gap: 8 }}>
                  <strong>{rec.targetShade || 'Hồ sơ kỹ thuật tóc'}</strong>
                  <span className="badge neutral">{HAIR_LENGTH_LABEL[rec.hairLength] ?? rec.hairLength} · {HAIR_THICKNESS_LABEL[rec.hairThickness] ?? rec.hairThickness}</span>
                  {rec.bleachCount > 0 && <span className="badge warn">Tẩy {rec.bleachCount} lần</span>}
                  {rec.allergyNote && <span className="badge bad">Lưu ý dị ứng</span>}
                  {rec.patchTestPassed === true && <span className="badge ok">Test da ổn</span>}
                  {rec.patchTestPassed === false && <span className="badge bad">Test da phản ứng</span>}
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <span className="muted small">{dateTime(rec.recordedAt)}{rec.stylist ? ` · ${rec.stylist.fullName}` : ''}</span>
                  {canDelete && (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={act.busy} onClick={() => void remove(rec.id)}>Xóa</button>
                  )}
                </div>
              </div>
              <div className="small muted">
                {[rec.baseLevel && `Nền: ${rec.baseLevel}`, rec.nextTouchUpWeeks && `Dặm lại sau ${rec.nextTouchUpWeeks} tuần`, rec.branch?.name].filter(Boolean).join(' · ')}
              </div>
              {rec.formulaMix && <div className="small"><strong>Công thức pha:</strong> {rec.formulaMix}</div>}
              {rec.allergyNote && <div className="small" style={{ color: 'var(--bad, #d14343)' }}><strong>Dị ứng / da đầu:</strong> {rec.allergyNote}</div>}
              {rec.resultNote && <div className="small muted"><strong>Kết quả:</strong> {rec.resultNote}</div>}
            </div>
          ))}
        </div>
      )}
      {adding && (
        <AddHairFormulaModal
          customerId={customerId}
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            formulas.reload();
          }}
        />
      )}
    </div>
  );
}

function AddHairFormulaModal({ customerId, onClose, onDone }: { customerId: number; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({
    hairLength: 'MEDIUM' as HairLength,
    hairThickness: 'NORMAL' as HairThickness,
    baseLevel: '',
    bleachCount: 0,
    targetShade: '',
    formulaMix: '',
    allergyNote: '',
    patchTestPassed: '' as '' | 'true' | 'false',
    resultNote: '',
    nextTouchUpWeeks: '',
  });
  const act = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() =>
      api<HairFormulaRecord>(`/customers/${customerId}/hair-formulas`, {
        body: {
          hairLength: f.hairLength,
          hairThickness: f.hairThickness,
          baseLevel: f.baseLevel.trim() || undefined,
          bleachCount: Number(f.bleachCount) || 0,
          targetShade: f.targetShade.trim() || undefined,
          formulaMix: f.formulaMix.trim() || undefined,
          allergyNote: f.allergyNote.trim() || undefined,
          patchTestPassed: f.patchTestPassed === '' ? undefined : f.patchTestPassed === 'true',
          resultNote: f.resultNote.trim() || undefined,
          nextTouchUpWeeks: f.nextTouchUpWeeks ? Number(f.nextTouchUpWeeks) : undefined,
        },
      }),
    );
    if (r) onDone();
  }

  return (
    <Modal
      title="Ghi công thức màu & hóa chất"
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Hủy bỏ</button>
          <button type="submit" form="hair-formula-form" className="btn btn-gold" disabled={act.busy}>Lưu công thức</button>
        </>
      }
    >
      <form id="hair-formula-form" className="stack" onSubmit={submit}>
        <div className="form-grid">
          <Field label="Độ dài tóc">
            <select className="input" value={f.hairLength} onChange={(e) => setF({ ...f, hairLength: e.target.value as HairLength })}>
              {Object.entries(HAIR_LENGTH_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Độ dày tóc">
            <select className="input" value={f.hairThickness} onChange={(e) => setF({ ...f, hairThickness: e.target.value as HairThickness })}>
              {Object.entries(HAIR_THICKNESS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Cấp độ nền tóc">
            <input className="input" placeholder="VD: 3, 6N, 8.1" value={f.baseLevel} onChange={(e) => setF({ ...f, baseLevel: e.target.value })} />
          </Field>
          <Field label="Số lần tẩy">
            <input className="input" type="number" min={0} max={20} value={f.bleachCount} onChange={(e) => setF({ ...f, bleachCount: Number(e.target.value) })} />
          </Field>
          <Field label="Màu / kết quả mục tiêu">
            <input className="input" placeholder="VD: Nâu lạnh 6.1" value={f.targetShade} onChange={(e) => setF({ ...f, targetShade: e.target.value })} />
          </Field>
          <Field label="Chu kỳ dặm lại (tuần)">
            <input className="input" type="number" min={1} max={104} placeholder="VD: 6" value={f.nextTouchUpWeeks} onChange={(e) => setF({ ...f, nextTouchUpWeeks: e.target.value })} />
          </Field>
          <Field label="Kết quả test dị ứng da đầu">
            <select className="input" value={f.patchTestPassed} onChange={(e) => setF({ ...f, patchTestPassed: e.target.value as '' | 'true' | 'false' })}>
              <option value="">Chưa test</option>
              <option value="true">Đạt (không kích ứng)</option>
              <option value="false">Có phản ứng / cần lưu ý</option>
            </select>
          </Field>
        </div>
        <Field label="Công thức pha hóa chất">
          <textarea className="input" rows={2} placeholder="VD: 60g 6.1 + 10g 0.88 + 70ml Oxy 6%" value={f.formulaMix} onChange={(e) => setF({ ...f, formulaMix: e.target.value })} />
        </Field>
        <Field label="Lưu ý dị ứng / da đầu nhạy cảm">
          <textarea className="input" rows={2} placeholder="Để trống nếu không có dị ứng" value={f.allergyNote} onChange={(e) => setF({ ...f, allergyNote: e.target.value })} />
        </Field>
        <Field label="Nhận xét tình trạng tóc sau làm">
          <textarea className="input" rows={2} value={f.resultNote} onChange={(e) => setF({ ...f, resultNote: e.target.value })} />
        </Field>
        <ErrorAlert error={act.error} />
      </form>
    </Modal>
  );
}
