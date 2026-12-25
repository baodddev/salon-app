import { FormEvent, useState } from 'react';
import { api } from '@salon/shared/api';
import { useAuth } from '@salon/shared/auth';
import { date, dateTime, todayVN } from '@salon/shared/format';
import { RECALL_STATUS, WAITLIST_STATUS } from '../../lib/labels';
import { useAction, useLoad } from '../../lib/util';
import { useServices } from '../../lib/data';
import type { RecallTask, WaitlistEntry } from '../../lib/types';
import { BranchStatus, useStaffBranch } from '../../layout/StaffLayout';
import { useDeskRealtime } from './useDeskRealtime';
import { Modal } from '../../components/Overlay';
import { DatePicker } from '../../components/DatePicker';
import { Empty, ErrorAlert, Field, Loading, OkAlert, PageHead, Segmented, StatusBadge } from '../../components/ui';

type Tab = 'recalls' | 'waitlist';

export function RetentionPage() {
  const scope = useStaffBranch();
  if (!scope.selectedBranch || scope.error) return <BranchStatus {...scope} />;
  return <BranchRetention key={scope.selectedBranch.id} branchId={scope.selectedBranch.id} branchName={scope.selectedBranch.name} />;
}

function BranchRetention({ branchId, branchName }: { branchId: number; branchName: string }) {
  const { user } = useAuth();
  const isOwner = user?.role === 'OWNER';
  const [tab, setTab] = useState<Tab>('recalls');
  const [recallStatus, setRecallStatus] = useState<'PENDING' | 'CALLED' | 'BOOKED' | 'DISMISSED' | ''>('PENDING');
  const [waitDate, setWaitDate] = useState('');
  const [waitStatus, setWaitStatus] = useState<'WAITING' | 'NOTIFIED' | 'CONVERTED' | 'CANCELLED' | ''>('');
  const [addingWait, setAddingWait] = useState(false);
  const [updatingRecall, setUpdatingRecall] = useState<RecallTask | null>(null);
  const act = useAction();

  const recalls = useLoad(
    () => api<RecallTask[]>('/retention/recalls', { query: { branchId, status: recallStatus || undefined } }),
    [branchId, recallStatus],
  );
  const waitlist = useLoad(
    () => api<WaitlistEntry[]>('/waitlist', { query: { branchId, date: waitDate || undefined, status: waitStatus || undefined } }),
    [branchId, waitDate, waitStatus],
  );
  const services = useServices();

  useDeskRealtime(() => waitlist.reload(), (e) => e.kind === 'desk.waitlist' && e.branchId === branchId);

  async function generateRecalls() {
    const r = await act.run(
      () => api<{ created: number; horizon: string }>('/retention/recalls/generate', { method: 'POST', query: { branchId } }),
      (res) => `Đã tạo ${res.created} tác vụ nhắc khách quay lại (đến ${date(res.horizon)})`,
    );
    if (r) recalls.reload();
  }

  async function evaluateAnnual() {
    const r = await act.run(
      () => api<{ evaluated: number; expiredPoints: number }>('/loyalty/evaluate-annual', { method: 'POST' }),
      (res) => `Đã xét lại hạng năm cho ${res.evaluated} khách (hết hạn ${res.expiredPoints} điểm)`,
    );
    if (r) recalls.reload();
  }

  async function waitlistAction(entry: WaitlistEntry, action: 'notify' | 'cancel') {
    const r = await act.run(
      () => api(`/waitlist/${entry.id}/${action}`, { method: 'POST' }),
      action === 'notify' ? `Đã đánh dấu báo có chỗ cho ${entry.name}` : `Đã hủy waitlist của ${entry.name}`,
    );
    if (r) waitlist.reload();
  }

  const svcName = (id: number) => services.data?.find((s) => s.id === id)?.name ?? `#${id}`;

  return (
    <div className="page stack">
      <PageHead
        eyebrow={branchName}
        title="Chăm sóc quay lại & Waitlist"
        sub="Chủ động nhắc khách dặm chân nhuộm / phục hồi theo chu kỳ, tự khớp danh sách chờ khi có lịch hủy."
        actions={
          <>
            {isOwner && (
              <button type="button" className="btn btn-outline btn-sm" disabled={act.busy} onClick={() => void evaluateAnnual()}>
                Xét hạng năm
              </button>
            )}
            {tab === 'recalls' ? (
              <button type="button" className="btn btn-gold btn-sm" disabled={act.busy} onClick={() => void generateRecalls()}>
                Tạo danh sách nhắc
              </button>
            ) : (
              <button type="button" className="btn btn-gold btn-sm" onClick={() => setAddingWait(true)}>
                + Thêm vào waitlist
              </button>
            )}
          </>
        }
      />

      <div className="filter-bar">
        <Segmented<Tab>
          label="Chế độ xem"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'recalls', label: `Nhắc quay lại (${recalls.data?.length ?? 0})` },
            { value: 'waitlist', label: `Danh sách chờ (${waitlist.data?.length ?? 0})` },
          ]}
        />
        {tab === 'recalls' ? (
          <select className="input" style={{ width: 'auto' }} value={recallStatus} onChange={(e) => setRecallStatus(e.target.value as typeof recallStatus)}>
            <option value="">Tất cả trạng thái</option>
            {Object.entries(RECALL_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        ) : (
          <div className="filter-controls">
            <DatePicker allowClear placeholder="Mọi ngày" value={waitDate} onChange={setWaitDate} />
            <select className="input" style={{ width: 'auto' }} value={waitStatus} onChange={(e) => setWaitStatus(e.target.value as typeof waitStatus)}>
              <option value="">Tất cả trạng thái</option>
              {Object.entries(WAITLIST_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
        )}
      </div>

      <ErrorAlert error={act.error ?? (tab === 'recalls' ? recalls.error : waitlist.error)} />
      <OkAlert message={act.message} />

      {tab === 'recalls' && (
        <>
          {recalls.loading && !recalls.data && <Loading />}
          {recalls.data && recalls.data.length === 0 && (
            <Empty>Chưa có tác vụ nhắc khách quay lại nào. Bấm “Tạo danh sách nhắc” để quét từ hóa đơn &amp; hồ sơ công thức.</Empty>
          )}
          {recalls.data && recalls.data.length > 0 && (
            <div className="card flush table-wrap">
              <table className="table">
                <thead>
                  <tr><th>Hạn nhắc</th><th>Khách hàng</th><th>Lý do</th><th>Trạng thái</th><th>Ghi chú / xử lý</th><th>Thao tác</th></tr>
                </thead>
                <tbody>
                  {recalls.data.map((t) => (
                    <tr key={t.id}>
                      <td className="tabular">{date(t.dueDate)}</td>
                      <td>
                        <strong>{t.customer.fullName}</strong>
                        <div className="muted small">{t.customer.phone}</div>
                      </td>
                      <td className="small">{t.reason}</td>
                      <td><StatusBadge map={RECALL_STATUS} value={t.status} /></td>
                      <td className="small">
                        {t.note || '—'}
                        {t.handledBy && <div className="muted">{t.handledBy.fullName}</div>}
                      </td>
                      <td>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setUpdatingRecall(t)}>Cập nhật</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {tab === 'waitlist' && (
        <>
          {waitlist.loading && !waitlist.data && <Loading />}
          {waitlist.data && waitlist.data.length === 0 && <Empty>Chưa có khách nào trong danh sách chờ.</Empty>}
          {waitlist.data && waitlist.data.length > 0 && (
            <div className="card flush table-wrap">
              <table className="table">
                <thead>
                  <tr><th>Ngày mong muốn</th><th>Khách hàng</th><th>Dịch vụ</th><th>Trạng thái</th><th>Ghi chú</th><th>Thao tác</th></tr>
                </thead>
                <tbody>
                  {waitlist.data.map((w) => (
                    <tr key={w.id}>
                      <td className="tabular">
                        <div>{date(w.desiredDate)}</div>
                        <div className="muted small">{w.preferredTime ?? 'Cả ngày'}</div>
                      </td>
                      <td>
                        <strong>{w.name}</strong>
                        <div className="muted small">{w.phone}</div>
                      </td>
                      <td className="small">{w.serviceIds.map(svcName).join(', ')}</td>
                      <td>
                        <StatusBadge map={WAITLIST_STATUS} value={w.status} />
                        {w.notifiedAt && <div className="muted small">{dateTime(w.notifiedAt)}</div>}
                      </td>
                      <td className="small">{w.note || '—'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {w.status === 'WAITING' && (
                          <button type="button" className="btn btn-gold btn-sm" disabled={act.busy} onClick={() => void waitlistAction(w, 'notify')}>
                            Báo có chỗ
                          </button>
                        )}{' '}
                        {(w.status === 'WAITING' || w.status === 'NOTIFIED') && (
                          <button type="button" className="btn btn-danger btn-sm" disabled={act.busy} onClick={() => void waitlistAction(w, 'cancel')}>
                            Hủy
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {updatingRecall && (
        <UpdateRecallModal
          task={updatingRecall}
          onClose={() => setUpdatingRecall(null)}
          onDone={() => {
            setUpdatingRecall(null);
            act.setMessage('Đã cập nhật tác vụ chăm sóc');
            recalls.reload();
          }}
        />
      )}
      {addingWait && (
        <AddWaitlistModal
          branchId={branchId}
          services={(services.data ?? []).filter((s) => s.status === 'ACTIVE')}
          onClose={() => setAddingWait(false)}
          onDone={() => {
            setAddingWait(false);
            act.setMessage('Đã thêm khách vào danh sách chờ');
            waitlist.reload();
          }}
        />
      )}
    </div>
  );
}

function UpdateRecallModal({ task, onClose, onDone }: { task: RecallTask; onClose: () => void; onDone: () => void }) {
  const [status, setStatus] = useState(task.status);
  const [note, setNote] = useState(task.note ?? '');
  const act = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() => api(`/retention/recalls/${task.id}`, { method: 'PATCH', body: { status, note: note.trim() || undefined } }));
    if (r) onDone();
  }

  return (
    <Modal title={`Cập nhật nhắc khách · ${task.customer.fullName}`} eyebrow={task.reason} onClose={onClose} footer={<><button type="button" className="btn btn-outline" onClick={onClose}>Hủy</button><button type="submit" form="recall-upd" className="btn btn-gold" disabled={act.busy}>Lưu</button></>}>
      <form id="recall-upd" className="stack" onSubmit={submit}>
        <Field label="Trạng thái">
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value as RecallTask['status'])}>
            {Object.entries(RECALL_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </Field>
        <Field label="Ghi chú liên hệ">
          <textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: Đã gọi, khách hẹn đặt cuối tuần" />
        </Field>
        <ErrorAlert error={act.error} />
      </form>
    </Modal>
  );
}

function AddWaitlistModal({
  branchId,
  services,
  onClose,
  onDone,
}: {
  branchId: number;
  services: { id: number; name: string }[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [desiredDate, setDesiredDate] = useState(todayVN());
  const [preferredTime, setPreferredTime] = useState('');
  const [serviceIds, setServiceIds] = useState<number[]>([]);
  const [note, setNote] = useState('');
  const act = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!serviceIds.length) return act.setError('Chọn ít nhất 1 dịch vụ');
    const r = await act.run(() =>
      api('/waitlist', {
        body: {
          branchId,
          name: name.trim(),
          phone: phone.trim(),
          desiredDate,
          preferredTime: preferredTime || undefined,
          serviceIds,
          note: note.trim() || undefined,
        },
      }),
    );
    if (r) onDone();
  }

  return (
    <Modal title="Thêm khách vào danh sách chờ" wide onClose={onClose} footer={<><button type="button" className="btn btn-outline" onClick={onClose}>Hủy</button><button type="submit" form="add-wait" className="btn btn-gold" disabled={act.busy}>Thêm</button></>}>
      <form id="add-wait" className="stack" onSubmit={submit}>
        <div className="form-grid">
          <Field label="Họ tên"><input className="input" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Số điện thoại"><input className="input" required inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          <Field label="Ngày mong muốn"><DatePicker value={desiredDate} onChange={setDesiredDate} /></Field>
          <Field label="Giờ ưu tiên (tùy chọn)"><input className="input" type="time" value={preferredTime} onChange={(e) => setPreferredTime(e.target.value)} /></Field>
        </div>
        <fieldset className="plain-fieldset">
          <legend className="lbl">Dịch vụ quan tâm ({serviceIds.length})</legend>
          <div className="check-grid">
            {services.map((s) => (
              <label key={s.id} className="check">
                <input
                  type="checkbox"
                  checked={serviceIds.includes(s.id)}
                  onChange={(e) => setServiceIds(e.target.checked ? [...serviceIds, s.id] : serviceIds.filter((x) => x !== s.id))}
                />
                <span className="small">{s.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Ghi chú"><textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <ErrorAlert error={act.error} />
      </form>
    </Modal>
  );
}
