import { FormEvent, useState } from 'react';
import { api } from '@salon/shared/api';
import { useAuth } from '@salon/shared/auth';
import { dateTime, vnd } from '@salon/shared/format';
import { CASH_DRAWER_STATUS } from '../../lib/labels';
import { useAction, useLoad } from '../../lib/util';
import type { CashDrawerShift } from '../../lib/types';
import { BranchStatus, useStaffBranch } from '../../layout/StaffLayout';
import { Modal } from '../../components/Overlay';
import { Empty, ErrorAlert, Field, Kpi, Loading, OkAlert, PageHead, StatusBadge } from '../../components/ui';

export function CashDrawerPage() {
  const scope = useStaffBranch();
  if (!scope.selectedBranch || scope.error) return <BranchStatus {...scope} />;
  return <BranchCashDrawer key={scope.selectedBranch.id} branchId={scope.selectedBranch.id} branchName={scope.selectedBranch.name} />;
}

function BranchCashDrawer({ branchId, branchName }: { branchId: number; branchName: string }) {
  const { user } = useAuth();
  const canReview = user?.role === 'OWNER' || user?.role === 'BRANCH_MANAGER';
  const shifts = useLoad(() => api<CashDrawerShift[]>('/cash-drawer', { query: { branchId } }), [branchId]);
  const [opening, setOpening] = useState(false);
  const [closing, setClosing] = useState<CashDrawerShift | null>(null);
  const [reviewing, setReviewing] = useState<CashDrawerShift | null>(null);
  const act = useAction();

  const list = shifts.data ?? [];
  const openShift = list.find((s) => s.status === 'OPEN');
  const flaggedCount = list.filter((s) => s.status === 'CLOSED' && (s.discrepancy ?? 0) !== 0 && !s.reviewedAt).length;

  return (
    <div className="page stack">
      <PageHead
        eyebrow={branchName}
        title="Chốt két tiền mặt"
        sub="Mở ca ghi tiền lẻ đầu ca, cuối ca kiểm đếm tiền mặt thực tế để đối chiếu thừa/thiếu."
        actions={
          openShift ? (
            <button type="button" className="btn btn-gold" onClick={() => setClosing(openShift)}>Đóng ca #{openShift.id}</button>
          ) : (
            <button type="button" className="btn btn-gold" onClick={() => setOpening(true)}>+ Mở ca két</button>
          )
        }
      />

      <div className="kpi-grid">
        <Kpi label="Trạng thái két" value={openShift ? `Đang mở (#${openShift.id})` : 'Đang đóng'} tone={openShift ? 'gold' : undefined} />
        <Kpi label="Tiền lẻ đầu ca hiện tại" value={openShift ? vnd(openShift.openingFloat) : '—'} />
        <Kpi label="Ca lệch chưa duyệt" value={flaggedCount} tone={flaggedCount > 0 ? 'bad' : undefined} />
      </div>

      <ErrorAlert error={shifts.error ?? act.error} />
      <OkAlert message={act.message} />
      {shifts.loading && !shifts.data && <Loading />}
      {shifts.data && list.length === 0 && <Empty>Chưa có ca chốt két nào tại chi nhánh này.</Empty>}

      {list.length > 0 && (
        <div className="card flush table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Ca</th>
                <th>Mở ca</th>
                <th>Đóng ca</th>
                <th className="num">Đầu ca</th>
                <th className="num">Kỳ vọng</th>
                <th className="num">Thực đếm</th>
                <th className="num">Chênh lệch</th>
                <th>Trạng thái</th>
                <th>Đối soát</th>
              </tr>
            </thead>
            <tbody>
              {list.map((s) => {
                const diff = s.discrepancy ?? 0;
                return (
                  <tr key={s.id}>
                    <td className="tabular">#{s.id}</td>
                    <td className="small">
                      <div>{dateTime(s.openedAt)}</div>
                      <div className="muted">{s.openedBy?.fullName ?? '—'}</div>
                    </td>
                    <td className="small">
                      {s.closedAt ? (
                        <>
                          <div>{dateTime(s.closedAt)}</div>
                          <div className="muted">{s.closedBy?.fullName ?? '—'}</div>
                        </>
                      ) : '—'}
                    </td>
                    <td className="num">{vnd(s.openingFloat)}</td>
                    <td className="num">{s.expectedCash != null ? vnd(s.expectedCash) : '—'}</td>
                    <td className="num">{s.actualCash != null ? vnd(s.actualCash) : '—'}</td>
                    <td className="num" style={{ color: diff < 0 ? 'var(--bad, #d14343)' : diff > 0 ? 'var(--gold, #b88a44)' : undefined }}>
                      {s.discrepancy != null ? `${diff > 0 ? '+' : ''}${vnd(diff)}` : '—'}
                    </td>
                    <td><StatusBadge map={CASH_DRAWER_STATUS} value={s.status} /></td>
                    <td className="small">
                      {s.status === 'OPEN' ? (
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setClosing(s)}>Đóng ca</button>
                      ) : s.reviewedAt ? (
                        <span className="badge ok" title={s.reviewNote ?? ''}>Đã duyệt · {s.reviewedBy?.fullName ?? ''}</span>
                      ) : canReview ? (
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setReviewing(s)}>Duyệt ca</button>
                      ) : (
                        <span className="muted">Chờ quản lý</span>
                      )}
                      {s.note && <div className="muted">{s.note}</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {opening && (
        <OpenShiftModal
          branchId={branchId}
          onClose={() => setOpening(false)}
          onDone={(s) => {
            setOpening(false);
            act.setMessage(`Đã mở ca két #${s.id}`);
            shifts.reload();
          }}
        />
      )}
      {closing && (
        <CloseShiftModal
          shift={closing}
          onClose={() => setClosing(null)}
          onDone={(s) => {
            setClosing(null);
            act.setMessage(`Đã đóng ca két #${s.id} · chênh lệch ${vnd(s.discrepancy ?? 0)}`);
            shifts.reload();
          }}
        />
      )}
      {reviewing && (
        <ReviewShiftModal
          shift={reviewing}
          onClose={() => setReviewing(null)}
          onDone={(s) => {
            setReviewing(null);
            act.setMessage(`Đã duyệt ca két #${s.id}`);
            shifts.reload();
          }}
        />
      )}
    </div>
  );
}

function OpenShiftModal({ branchId, onClose, onDone }: { branchId: number; onClose: () => void; onDone: (s: CashDrawerShift) => void }) {
  const [openingFloat, setOpeningFloat] = useState('500000');
  const [note, setNote] = useState('');
  const act = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() => api<CashDrawerShift>('/cash-drawer/open', { body: { branchId, openingFloat: Number(openingFloat) || 0, note: note.trim() || undefined } }));
    if (r) onDone(r);
  }

  return (
    <Modal title="Mở ca két tiền mặt" onClose={onClose} footer={<><button type="button" className="btn btn-outline" onClick={onClose}>Hủy</button><button type="submit" form="open-shift" className="btn btn-gold" disabled={act.busy}>Mở ca</button></>}>
      <form id="open-shift" className="stack" onSubmit={submit}>
        <Field label="Tiền lẻ đầu ca (₫)"><input className="input" type="number" min={0} step={10000} value={openingFloat} onChange={(e) => setOpeningFloat(e.target.value)} /></Field>
        <Field label="Ghi chú"><textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: Bàn giao từ ca sáng" /></Field>
        <ErrorAlert error={act.error} />
      </form>
    </Modal>
  );
}

function CloseShiftModal({ shift, onClose, onDone }: { shift: CashDrawerShift; onClose: () => void; onDone: (s: CashDrawerShift) => void }) {
  const [actualCash, setActualCash] = useState('');
  const [note, setNote] = useState('');
  const act = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (actualCash.trim() === '') return act.setError('Nhập số tiền mặt thực đếm được trong két');
    const r = await act.run(() => api<CashDrawerShift>(`/cash-drawer/${shift.id}/close`, { body: { actualCash: Number(actualCash), note: note.trim() || undefined } }));
    if (r) onDone(r);
  }

  return (
    <Modal title={`Đóng ca két #${shift.id}`} eyebrow={`Đầu ca ${vnd(shift.openingFloat)}`} onClose={onClose} footer={<><button type="button" className="btn btn-outline" onClick={onClose}>Hủy</button><button type="submit" form="close-shift" className="btn btn-gold" disabled={act.busy}>Chốt két</button></>}>
      <form id="close-shift" className="stack" onSubmit={submit}>
        <Field label="Tiền mặt thực tế kiểm đếm (₫)"><input className="input" type="number" min={0} step={1000} required value={actualCash} onChange={(e) => setActualCash(e.target.value)} /></Field>
        <Field label="Ghi chú cuối ca"><textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: Giải thích nếu thừa/thiếu tiền" /></Field>
        <ErrorAlert error={act.error} />
      </form>
    </Modal>
  );
}

function ReviewShiftModal({ shift, onClose, onDone }: { shift: CashDrawerShift; onClose: () => void; onDone: (s: CashDrawerShift) => void }) {
  const [note, setNote] = useState('');
  const act = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() => api<CashDrawerShift>(`/cash-drawer/${shift.id}/review`, { body: { note: note.trim() || undefined } }));
    if (r) onDone(r);
  }

  return (
    <Modal title={`Duyệt đối soát ca #${shift.id}`} eyebrow={`Chênh lệch: ${vnd(shift.discrepancy ?? 0)}`} onClose={onClose} footer={<><button type="button" className="btn btn-outline" onClick={onClose}>Hủy</button><button type="submit" form="review-shift" className="btn btn-gold" disabled={act.busy}>Xác nhận duyệt</button></>}>
      <form id="review-shift" className="stack" onSubmit={submit}>
        <div className="small muted">Kỳ vọng: {vnd(shift.expectedCash ?? 0)} · Thực đếm: {vnd(shift.actualCash ?? 0)}</div>
        <Field label="Ghi chú duyệt"><textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <ErrorAlert error={act.error} />
      </form>
    </Modal>
  );
}
