import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { isStylist, useEmployees, useServices } from '../../lib/data';
import type { Session } from '../../lib/types';
import { useAction, useLoad } from '../../lib/util';
import { Modal } from '../../components/Overlay';
import { Empty, ErrorAlert, Loading, OkAlert, PageHead } from '../../components/ui';

interface QueueEntry {
  id: number;
  name: string;
  phone: string | null;
  serviceIds: number[];
  stylistId: number | null;
  createdAt: string;
}

export function WalkInQueuePage() {
  const queue = useLoad(() => api<QueueEntry[]>('/walk-in-queue'));
  const services = useServices();
  const employees = useEmployees();
  const act = useAction();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [stylistId, setStylistId] = useState('');
  const [cancelEntry, setCancelEntry] = useState<QueueEntry | null>(null);
  const [now, setNow] = useState(Date.now);
  const { reload } = queue;

  useEffect(() => {
    const timer = window.setInterval(() => { setNow(Date.now()); reload(); }, 60_000);
    return () => window.clearInterval(timer);
  }, [reload]);

  const activeServices = (services.data ?? []).filter((service) => service.status === 'ACTIVE');
  const stylists = (employees.data ?? []).filter((employee) =>
    isStylist(employee) && (employee.skills ?? []).some((skill) => skill.id === Number(serviceId)));

  async function add(e: FormEvent) {
    e.preventDefault();
    if (act.busy) return;
    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();
    if (!trimmedName || trimmedName.length > 120) return act.setError('Nhập tên khách từ 1 đến 120 ký tự');
    if (!serviceId) return act.setError('Chọn dịch vụ');
    if (trimmedPhone && !/^(?!0+$)0\d{9,10}$/.test(trimmedPhone)) return act.setError('Số điện thoại không hợp lệ');
    const result = await act.run(() => api<QueueEntry>('/walk-in-queue', {
      body: { name: trimmedName, phone: trimmedPhone || undefined, serviceIds: [Number(serviceId)], stylistId: stylistId ? Number(stylistId) : undefined },
    }), 'Đã thêm khách vào hàng chờ');
    if (!result) return;
    setName('');
    setPhone('');
    setServiceId('');
    setStylistId('');
    setNow(Date.now());
    reload();
  }

  async function call(entry: QueueEntry) {
    await act.run(() => api<Session>(`/walk-in-queue/${entry.id}/call`, { method: 'POST' }),
      (session) => `Đã gọi ${entry.name} vào phiên ${session.code}`);
    reload();
  }

  async function cancel(entry: QueueEntry) {
    const done = await act.run(async () => {
      await api(`/walk-in-queue/${entry.id}/cancel`, { method: 'POST' });
      return true;
    }, `Đã bỏ ${entry.name} khỏi hàng chờ`);
    if (done) setCancelEntry(null);
    reload();
  }

  return (
    <div className="page stack">
      <PageHead title="Hàng chờ walk-in" actions={
        <button type="button" className="btn btn-outline btn-sm" onClick={() => {
          setNow(Date.now());
          reload();
          services.reload();
          employees.reload();
        }}>Làm mới</button>
      } />
      <form className="card stack" onSubmit={add}>
        <div className="form-grid">
          <label className="field"><span>Tên khách</span><input className="input" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="field"><span>Số điện thoại (không bắt buộc)</span><input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
          <label className="field">
            <span>Dịch vụ</span>
            <select className="input" name="serviceId" required value={serviceId} onChange={(e) => { setServiceId(e.target.value); setStylistId(''); }}>
              <option value="">Chọn dịch vụ</option>
              {activeServices.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Thợ mong muốn</span>
            <select className="input" value={stylistId} disabled={!serviceId} onChange={(e) => setStylistId(e.target.value)}>
              <option value="">Không yêu cầu</option>
              {stylists.map((employee) => <option key={employee.id} value={employee.id}>{employee.fullName}</option>)}
            </select>
          </label>
        </div>
        <div className="row"><button type="submit" className="btn btn-gold" disabled={act.busy || !services.data}>Thêm vào hàng chờ</button></div>
      </form>
      <ErrorAlert error={services.error ?? employees.error} />
      <ErrorAlert error={queue.error} />
      {!cancelEntry && <ErrorAlert error={act.error} />}
      <OkAlert message={act.message} />
      <div className="row"><Link to="/phuc-vu">Đang phục vụ</Link></div>
      {queue.loading && !queue.data && <Loading />}
      {queue.data?.length === 0 && <Empty>Chưa có khách đang chờ.</Empty>}
      {!!queue.data?.length && <div className="grid" style={{ ['--min' as string]: '20rem' }}>
        {queue.data.map((entry) => {
          const createdAt = Date.parse(entry.createdAt);
          const wait = Number.isFinite(createdAt) ? `${Math.max(0, Math.floor((now - createdAt) / 60_000))} phút` : '—';
          const serviceNames = entry.serviceIds.map((id) => services.data?.find((service) => service.id === id)?.name ?? `Dịch vụ #${id}`);
          const stylist = entry.stylistId === null ? 'Không yêu cầu' :
            employees.data?.find((employee) => employee.id === entry.stylistId)?.fullName ?? `Thợ #${entry.stylistId}`;
          return (
            <article key={entry.id} className="card stack" aria-label={entry.name}>
              <div className="spread"><strong>{entry.name}</strong><span>Đã chờ {wait}</span></div>
              {entry.phone && <span>{entry.phone}</span>}
              <span>{serviceNames.join(', ')} · Thợ mong muốn: {stylist}</span>
              <div className="row">
                <button type="button" className="btn btn-gold btn-sm" disabled={act.busy} onClick={() => call(entry)}>Gọi vào</button>
                <button type="button" className="btn btn-outline btn-sm" disabled={act.busy} onClick={() => { act.reset(); setCancelEntry(entry); }}>Bỏ khỏi hàng</button>
              </div>
            </article>
          );
        })}
      </div>}
      {cancelEntry && (
        <Modal title={`Bỏ ${cancelEntry.name} khỏi hàng chờ?`} onClose={() => { if (!act.busy) setCancelEntry(null); }} footer={
          <button type="button" className="btn btn-danger" disabled={act.busy} onClick={() => cancel(cancelEntry)}>Xác nhận bỏ khỏi hàng</button>
        }>
          <ErrorAlert error={act.error} />
        </Modal>
      )}
    </div>
  );
}
