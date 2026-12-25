import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, getToken } from '@salon/shared/api';
import { useAuth } from '@salon/shared/auth';
import { io } from 'socket.io-client';
import { dispatchDeskEvent, type DeskEvent } from '../pages/reception/useDeskRealtime';

interface Note {
  key: string;
  tone: 'ok' | 'bad' | 'warn' | 'info';
  title: string;
  body: string;
  invoiceId?: number;
}

interface DeskHandoffEvent {
  eventId: string;
  kind: 'customer.handoff_requested';
  branchId: number | null;
  isLoggedIn: boolean;
  at: string;
}

const POLL_MS = 15_000;
const SHOW_MS = 10_000;

/** Popup góc màn hình: lịch mới / lịch bị hủy / trạng thái giao dịch. Poll /notifications theo mốc thời gian server. */
export function Notifier({ branchId }: { branchId?: number }) {
  const { user } = useAuth();
  const [notes, setNotes] = useState<Note[]>([]);
  const since = useRef<string | null>(null);
  const seen = useRef(new Set<string>());

  useEffect(() => {
    if (!user) return;
    since.current = null; // lần gọi đầu chỉ lấy mốc, không hiện chuyện cũ
    seen.current.clear();
    setNotes([]);
    let alive = true;
    function show(items: Note[]) {
      const fresh = items.filter((note) => {
        if (seen.current.has(note.key)) return false;
        seen.current.add(note.key);
        while (seen.current.size > 500) seen.current.delete(seen.current.values().next().value!);
        return true;
      });
      if (fresh.length) setNotes((xs) => [...xs, ...fresh].slice(-5));
    }
    const socket = branchId && (user.role === 'OWNER' || user.role === 'BRANCH_MANAGER' || user.role === 'RECEPTIONIST')
      ? io({ path: '/api/realtime', transports: ['websocket'], auth: (done) => done({ token: getToken() }) })
      : null;
    socket?.on('connect', () => dispatchDeskEvent(null));
    socket?.on('desk.changed', (event: DeskEvent) => {
      if (event.branchId !== branchId) return;
      dispatchDeskEvent(event);
      const title = event.operationId ? 'Đã tiếp nhận khách walk-in'
        : {
          'appointment.created': 'Có lịch hẹn mới',
          'appointment.checked_in': 'Khách đã check-in',
          'session.completed': 'Dịch vụ đã hoàn thành',
          'desk.waitlist': 'Có khách waitlist khớp lịch trống',
        }[event.kind];
      const key = event.operationId ?? (event.kind === 'appointment.created' ? `appt-${event.appointmentId}-new` : event.eventId);
      show([{ key, title, tone: 'info', body: event.businessDate }]);
    });
    socket?.on('desk.handoff', (event: DeskHandoffEvent) => {
      if (event.branchId && event.branchId !== branchId) return;
      show([
        {
          key: `handoff-${event.eventId}`,
          title: 'Khách yêu cầu gặp nhân viên',
          tone: 'warn',
          body: event.isLoggedIn
            ? 'Khách đã đăng nhập đang cần lễ tân hỗ trợ trực tiếp từ Trợ lý AI.'
            : 'Khách vãng lai đang cần lễ tân hỗ trợ trực tiếp từ Trợ lý AI.',
        },
      ]);
    });
    const tick = async () => {
      try {
        const r = await api<{ now: string; items: Note[] }>('/notifications', { query: { since: since.current, branchId } });
        if (!alive) return;
        since.current = r.now;
        show(r.items);
      } catch {
        /* mất kết nối: thử lại ở lượt sau */
      }
    };
    tick();
    const t = window.setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      socket?.disconnect();
      window.clearInterval(t);
    };
  }, [user?.accountId, user?.role, branchId]);

  if (!user) return null;
  const craft = user.role === 'STYLIST' || user.role === 'ASSISTANT';
  const close = (key: string) => setNotes((xs) => xs.filter((n) => n.key !== key));

  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {notes.map((n) => (
        <Toast key={n.key} note={n} to={n.invoiceId ? `/hoa-don/${n.invoiceId}` : craft ? '/ngay-cua-toi' : '/lich-hom-nay'} onClose={() => close(n.key)} />
      ))}
    </div>
  );
}

function Toast({ note, to, onClose }: { note: Note; to: string; onClose: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onClose, SHOW_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className={`toast ${note.tone}`}>
      <div className="toast-body">
        <strong>{note.title}</strong>
        <span>{note.body}</span>
        <Link to={to} onClick={onClose}>Xem chi tiết</Link>
      </div>
      <button type="button" className="toast-close" aria-label="Đóng thông báo" onClick={onClose}>
        <span aria-hidden="true">✕</span>
      </button>
    </div>
  );
}
