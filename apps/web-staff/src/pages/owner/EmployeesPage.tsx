import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { EMPLOYEE_STATUS, POSITION_LABEL, WEEKDAY_LABEL } from '../../lib/labels';
import { useAction, useLoad } from '../../lib/util';
import { useServices } from '../../lib/data';
import { BranchStatus, branchLabel, useStaffBranch, type Branch } from '../../layout/StaffLayout';
import type { Employee, EmployeeBranchRotation, Position, Service } from '../../lib/types';
import { Modal } from '../../components/Overlay';
import { Empty, ErrorAlert, Field, Loading, OkAlert, PageHead, StatusBadge } from '../../components/ui';

type EmployeeWithBranch = Employee & { branch: Branch | null };

export function EmployeesPage() {
  const context = useStaffBranch();
  const branch = context.selectedBranch;
  return branch
    ? <BranchEmployees key={branch.id} branch={branch} />
    : <div className="page stack"><PageHead title="Nhân viên" actions={<EmployeeLinks />} /><BranchStatus {...context} /></div>;
}

function EmployeeLinks() {
  return <><Link className="btn btn-outline" to="/tai-khoan">Tài khoản đăng nhập</Link><Link className="btn btn-gold" to="/nhan-vien/tao-moi">+ Thêm nhân viên</Link></>;
}

function BranchEmployees({ branch }: { branch: Branch }) {
  const emps = useLoad(() => api<EmployeeWithBranch[]>('/employees'));
  const services = useServices(true);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [moving, setMoving] = useState<EmployeeWithBranch | null>(null);
  const [rotating, setRotating] = useState<Employee | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const rows = emps.data?.filter((employee) => employee.branch?.id === branch.id);
  const unassigned = emps.data?.filter((employee) => employee.branch === null) ?? [];

  return (
    <div className="page stack">
      <PageHead
        title={`Nhân viên · ${branchLabel(branch)}`}
        sub="Chuyên môn (kỹ năng) quyết định nhân viên nào được xếp làm thợ chính cho dịch vụ."
        actions={<EmployeeLinks />}
      />
      <ErrorAlert error={emps.error} />
      {emps.error && <button type="button" className="btn btn-outline" onClick={emps.reload}>Tải lại nhân viên</button>}
      <OkAlert message={message} />
      {emps.loading && !emps.data && <Loading />}
      {!emps.error && rows?.length === 0 && <Empty>Chi nhánh chưa có nhân viên.</Empty>}
      {!!rows?.length && (
        <div className="card flush table-wrap">
          <table className="table">
            <thead>
              <tr><th>Mã</th><th>Họ tên</th><th>Chức danh</th><th>Cấp bậc</th><th>Chuyên môn</th><th>Tài khoản</th><th>Trạng thái</th><th>Thao tác</th></tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id}>
                  <td className="small">{e.code}</td>
                  <td>{e.fullName}<div className="muted small">{e.phone ?? ''}</div></td>
                  <td>{POSITION_LABEL[e.position]}</td>
                  <td className="small">{e.level ?? '—'}</td>
                  <td className="small">{e.skills?.length ? `${e.skills.length} dịch vụ` : '—'}</td>
                  <td className="small">{e.username ?? <span className="muted">Chưa có</span>}</td>
                  <td><StatusBadge map={EMPLOYEE_STATUS} value={e.status} /></td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditing(e)}>Sửa</button>{' '}
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setRotating(e)}>Luân chuyển</button>{' '}
                    <button type="button" className="btn btn-outline btn-sm" disabled={emps.loading || !!emps.error} onClick={() => { setMoving(e); setMessage(null); }}>Điều chuyển</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!!unassigned.length && (
        <div className="card stack">
          <div className="small muted">Nhân viên chưa gán chi nhánh ({unassigned.length}) — bấm Điều chuyển để gán về chi nhánh phù hợp:</div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Mã</th><th>Họ tên</th><th>Chức danh</th><th>Trạng thái</th><th>Thao tác</th></tr>
              </thead>
              <tbody>
                {unassigned.map((e) => (
                  <tr key={e.id}>
                    <td className="small">{e.code}</td>
                    <td>{e.fullName}<div className="muted small">{e.phone ?? ''}</div></td>
                    <td>{POSITION_LABEL[e.position]}</td>
                    <td><StatusBadge map={EMPLOYEE_STATUS} value={e.status} /></td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditing(e)}>Sửa</button>{' '}
                      <button type="button" className="btn btn-outline btn-sm" disabled={emps.loading || !!emps.error} onClick={() => { setMoving(e); setMessage(null); }}>Điều chuyển</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {moving && <TransferEmployee employee={moving} source={moving.branch} onClose={() => setMoving(null)} onDone={(target) => {
        setMoving(null);
        setMessage(`Đã điều chuyển ${moving.fullName} đến ${target.name}.`);
        emps.setData((current) => current?.filter((employee) => employee.id !== moving.id) ?? null);
        void emps.reload();
      }} />}
      {editing && (
        <EmployeeForm
          emp={editing}
          services={services.data ?? []}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            emps.reload();
          }}
        />
      )}
      {rotating && <EmployeeRotationsModal employee={rotating} homeBranch={branch} onClose={() => setRotating(null)} />}
    </div>
  );
}

function TransferEmployee({ employee, source, onClose, onDone }: {
  employee: Employee; source: Branch | null; onClose: () => void; onDone: (branch: Branch) => void;
}) {
  const { branches, loading, error, reloadBranches } = useStaffBranch();
  const targets = branches.filter((branch) => branch.status === 'ACTIVE' && branch.id !== source?.id);
  const [targetId, setTargetId] = useState<number | null>(null);
  const target = targets.find((branch) => branch.id === targetId);
  const act = useAction();
  const close = () => { if (!act.busy) onClose(); };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!target || loading || error || act.busy) return;
    const saved = await act.run(() => api<EmployeeWithBranch>(`/employees/${employee.id}`, {
      method: 'PATCH', body: { branchId: target.id },
    }));
    if (saved) onDone(target);
  }

  return (
    <Modal title="Điều chuyển nhân viên" onClose={close} footer={<>
      <button type="button" className="btn btn-outline" disabled={act.busy} onClick={close}>Hủy</button>
      <button type="submit" form="transfer-form" className="btn btn-gold" disabled={!target || loading || !!error || act.busy}>Xác nhận</button>
    </>}>
      <form id="transfer-form" className="stack" onSubmit={submit}>
        <p>{employee.code} · {employee.fullName} · {source ? branchLabel(source) : 'Chưa gán chi nhánh'}</p>
        <Field label="Chi nhánh đích">
          <select className="input" value={target?.id ?? ''} disabled={!targets.length || act.busy} onChange={(e) => setTargetId(Number(e.target.value))}>
            <option value="">Chọn chi nhánh</option>
            {targets.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
          </select>
        </Field>
        {!targets.length && <p>Chưa có chi nhánh hoạt động khác để nhận nhân viên.</p>}
        <ErrorAlert error={act.error ?? error} />
        {error && <button type="button" className="btn btn-outline" onClick={reloadBranches}>Tải lại chi nhánh</button>}
      </form>
    </Modal>
  );
}

function EmployeeForm({ emp, services, onClose, onDone }: { emp: Employee | null; services: Service[]; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({
    fullName: emp?.fullName ?? '',
    phone: emp?.phone ?? '',
    position: (emp?.position ?? 'STYLIST') as Position,
    level: emp?.level ?? '',
    bio: emp?.bio ?? '',
    baseSalary: emp?.baseSalary ?? 0,
    status: emp?.status ?? 'ACTIVE',
    publicProfile: emp?.publicProfile ?? true,
    skillIds: (emp?.skills ?? []).map((s) => s.id),
  });
  const act = useAction();
  const cats = [...new Set(services.map((s) => s.category))];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.fullName.trim()) return act.setError('Nhập họ tên');
    const body = { ...f, phone: f.phone || undefined, level: f.level || undefined, bio: f.bio || undefined };
    const r = await act.run(() => (emp ? api(`/employees/${emp.id}`, { method: 'PATCH', body }) : api('/employees', { body })));
    if (r) onDone();
  }

  return (
    <Modal
      title={emp ? `Sửa ${emp.code} · ${emp.fullName}` : 'Thêm nhân viên'}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Hủy bỏ</button>
          <button type="submit" form="emp-form" className="btn btn-gold" disabled={act.busy}>Lưu</button>
        </>
      }
    >
      <form id="emp-form" className="stack" onSubmit={submit}>
        <div className="form-grid">
          <Field label="Họ tên"><input className="input" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
          <Field label="Số điện thoại"><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Chức danh">
            <select className="input" value={f.position} onChange={(e) => setF({ ...f, position: e.target.value as Position })}>
              {Object.entries(POSITION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Cấp bậc"><input className="input" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })} placeholder="VD: SENIOR STYLIST" /></Field>
          {f.position !== 'OWNER' && (
            <Field label="Lương cơ bản / tháng (₫)"><input className="input" type="number" min={0} step={100000} value={f.baseSalary} onChange={(e) => setF({ ...f, baseSalary: Math.max(0, Math.round(Number(e.target.value))) })} /></Field>
          )}
          <Field label="Trạng thái">
            <select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Employee['status'] })}>
              {Object.entries(EMPLOYEE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Giới thiệu"><textarea className="input" rows={2} value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} /></Field>
        <label className="check">
          <input type="checkbox" checked={f.publicProfile} onChange={(e) => setF({ ...f, publicProfile: e.target.checked })} />
          <span>Hiển thị trên website khách hàng</span>
        </label>
        <fieldset className="plain-fieldset">
          <legend className="lbl">Chuyên môn ({f.skillIds.length} dịch vụ)</legend>
          {cats.map((c) => (
            <div key={c} className="stack" style={{ gap: 6, marginTop: 8 }}>
              <span className="eyebrow">{c}</span>
              <div className="check-grid">
                {services.filter((s) => s.category === c).map((s) => (
                  <label key={s.id} className="check">
                    <input
                      type="checkbox"
                      checked={f.skillIds.includes(s.id)}
                      onChange={(e) => setF({ ...f, skillIds: e.target.checked ? [...f.skillIds, s.id] : f.skillIds.filter((x) => x !== s.id) })}
                    />
                    <span className="small">{s.name}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </fieldset>
        <p className="muted small" style={{ margin: 0 }}>Tài khoản đăng nhập và mật khẩu được quản lý ở trang <Link to="/tai-khoan">Tài khoản nhân viên</Link>.</p>
        <ErrorAlert error={act.error} />
      </form>
    </Modal>
  );
}

function EmployeeRotationsModal({ employee, homeBranch, onClose }: { employee: Employee; homeBranch: Branch; onClose: () => void }) {
  const { branches } = useStaffBranch();
  const rotations = useLoad(() => api<EmployeeBranchRotation[]>(`/employees/${employee.id}/rotations`), [employee.id]);
  const act = useAction();

  const rotMap = new Map((rotations.data ?? []).map((r) => [r.weekday, r.branch.id]));

  async function setDay(weekday: number, branchIdStr: string) {
    if (!branchIdStr) {
      if (!rotMap.has(weekday)) return;
      const r = await act.run(() => api(`/employees/${employee.id}/rotations/${weekday}`, { method: 'DELETE' }), `Đã gỡ luân chuyển ${WEEKDAY_LABEL[weekday]}`);
      if (r) rotations.reload();
      return;
    }
    const branchId = Number(branchIdStr);
    const r = await act.run(
      () => api(`/employees/${employee.id}/rotations/${weekday}`, { method: 'PUT', body: { branchId } }),
      `Đã xếp ${WEEKDAY_LABEL[weekday]} tại chi nhánh mới`,
    );
    if (r) rotations.reload();
  }

  return (
    <Modal
      title={`Lịch luân chuyển · ${employee.fullName}`}
      eyebrow={`Chi nhánh gốc: ${homeBranch.name} · chọn chi nhánh khác cho từng thứ trong tuần`}
      onClose={onClose}
      footer={<button type="button" className="btn btn-outline" onClick={onClose}>Đóng</button>}
    >
      <div className="stack">
        <ErrorAlert error={rotations.error ?? act.error} />
        <OkAlert message={act.message} />
        {rotations.loading && !rotations.data && <Loading />}
        {[1, 2, 3, 4, 5, 6, 0].map((wd) => (
          <div key={wd} className="row" style={{ gap: 12, alignItems: 'center' }}>
            <strong style={{ minWidth: 96 }}>{WEEKDAY_LABEL[wd]}</strong>
            <select
              className="input grow"
              disabled={act.busy}
              value={rotMap.get(wd) ?? ''}
              onChange={(e) => void setDay(wd, e.target.value)}
            >
              <option value="">Mặc định ({homeBranch.name})</option>
              {branches.filter((b) => b.status === 'ACTIVE').map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
        ))}
      </div>
    </Modal>
  );
}
