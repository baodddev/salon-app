import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { useAuth } from '@salon/shared/auth';
import { dateTime, vnd } from '@salon/shared/format';
import { DISCOUNT_APPROVAL_STATUS } from '../../lib/labels';
import { useAction, useLoad } from '../../lib/util';
import type { DiscountApprovalRequest } from '../../lib/types';
import { BranchStatus, useStaffBranch } from '../../layout/StaffLayout';
import { Modal } from '../../components/Overlay';
import { Empty, ErrorAlert, Field, Loading, OkAlert, PageHead, Segmented, StatusBadge } from '../../components/ui';

type Filter = '' | 'PENDING' | 'APPROVED' | 'REJECTED';

export function DiscountApprovalsPage() {
  const scope = useStaffBranch();
  if (!scope.selectedBranch || scope.error) return <BranchStatus {...scope} />;
  return <BranchDiscountApprovals key={scope.selectedBranch.id} branchId={scope.selectedBranch.id} branchName={scope.selectedBranch.name} />;
}

function BranchDiscountApprovals({ branchId, branchName }: { branchId: number; branchName: string }) {
  const { user } = useAuth();
  const canDecide = user?.role === 'OWNER' || user?.role === 'BRANCH_MANAGER';
  const [status, setStatus] = useState<Filter>('PENDING');
  const reqs = useLoad(
    () => api<DiscountApprovalRequest[]>('/discount-approvals', { query: { branchId, status: status || undefined } }),
    [branchId, status],
  );
  const [deciding, setDeciding] = useState<{ req: DiscountApprovalRequest; approve: boolean } | null>(null);
  const act = useAction();

  const list = reqs.data ?? [];

  return (
    <div className="page stack">
      <PageHead
        eyebrow={branchName}
        title="Duyệt giảm giá vượt ngưỡng"
        sub="Cơ chế maker-checker: khi lễ tân giảm giá vượt ngưỡng, chủ/quản lý duyệt tại đây trước khi áp vào hóa đơn."
      />

      <div className="filter-bar">
        <Segmented<Filter>
          label="Lọc trạng thái"
          value={status}
          onChange={setStatus}
          options={[
            { value: 'PENDING', label: 'Chờ duyệt' },
            { value: 'APPROVED', label: 'Đã duyệt' },
            { value: 'REJECTED', label: 'Từ chối' },
            { value: '', label: 'Tất cả' },
          ]}
        />
      </div>

      <ErrorAlert error={reqs.error ?? act.error} />
      <OkAlert message={act.message} />
      {reqs.loading && !reqs.data && <Loading />}
      {reqs.data && list.length === 0 && <Empty>Không có yêu cầu duyệt giảm giá nào.</Empty>}

      {list.length > 0 && (
        <div className="card flush table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Hóa đơn</th>
                <th>Người yêu cầu</th>
                <th className="num">Mức giảm</th>
                <th>Lý do</th>
                <th>Trạng thái</th>
                <th>Xử lý</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id}>
                  <td className="tabular">#{r.id}</td>
                  <td><Link to={`/hoa-don/${r.invoice.id}`}>{r.invoice.code}</Link></td>
                  <td className="small">
                    <div>{r.requestedBy?.fullName ?? '—'}</div>
                    <div className="muted">{dateTime(r.createdAt)}</div>
                  </td>
                  <td className="num"><strong>{vnd(r.amount)}</strong></td>
                  <td className="small">{r.description}</td>
                  <td><StatusBadge map={DISCOUNT_APPROVAL_STATUS} value={r.status} /></td>
                  <td className="small" style={{ whiteSpace: 'nowrap' }}>
                    {r.status === 'PENDING' && canDecide ? (
                      <div className="row" style={{ gap: 6 }}>
                        <button type="button" className="btn btn-gold btn-sm" onClick={() => setDeciding({ req: r, approve: true })}>Duyệt</button>
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => setDeciding({ req: r, approve: false })}>Từ chối</button>
                      </div>
                    ) : r.decidedBy ? (
                      <div>
                        <div>{r.decidedBy.fullName}</div>
                        {r.decisionNote && <div className="muted">{r.decisionNote}</div>}
                      </div>
                    ) : (
                      <span className="muted">Chờ quản lý</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {deciding && (
        <DecideModal
          req={deciding.req}
          approve={deciding.approve}
          onClose={() => setDeciding(null)}
          onDone={() => {
            setDeciding(null);
            act.setMessage(deciding.approve ? `Đã duyệt giảm giá #${deciding.req.id}` : `Đã từ chối yêu cầu #${deciding.req.id}`);
            reqs.reload();
          }}
        />
      )}
    </div>
  );
}

function DecideModal({ req, approve, onClose, onDone }: { req: DiscountApprovalRequest; approve: boolean; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const act = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() => api(`/discount-approvals/${req.id}/decide`, { body: { approve, note: note.trim() || undefined } }));
    if (r) onDone();
  }

  return (
    <Modal
      title={approve ? `Duyệt giảm ${vnd(req.amount)}?` : `Từ chối yêu cầu #${req.id}?`}
      eyebrow={`Hóa đơn ${req.invoice.code} · ${req.description}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Hủy</button>
          <button type="submit" form="decide-form" className={`btn ${approve ? 'btn-gold' : 'btn-danger'}`} disabled={act.busy}>
            {approve ? 'Xác nhận duyệt' : 'Xác nhận từ chối'}
          </button>
        </>
      }
    >
      <form id="decide-form" className="stack" onSubmit={submit}>
        <Field label="Ghi chú quyết định (không bắt buộc)">
          <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <ErrorAlert error={act.error} />
      </form>
    </Modal>
  );
}
