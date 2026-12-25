import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@salon/shared/api';
import { dateTime, time, todayVN, vnd } from '@salon/shared/format';
import { useServices } from '../../lib/data';
import {
  DEFAULT_TABLET_STATE,
  fetchTabletState,
  subscribeTabletState,
  type TabletState,
} from '../../lib/tabletControl';
import type { Invoice, Session } from '../../lib/types';
import { customerName, useAction, useLoad } from '../../lib/util';
import { ErrorAlert, Loading } from '../../components/ui';
import { AttendanceQrScanner } from './AttendanceQrScanner';
import { useDeskRealtime } from './useDeskRealtime';
import './desk-tablet.css';

type Punch = { checkedInAt: string; checkedOutAt?: string; late: boolean; early: boolean };

interface QueueEntry {
  id: number;
  name: string;
  phone: string | null;
  serviceIds: number[];
  stylistId: number | null;
  createdAt: string;
}

interface BranchInfo {
  branch?: { id: number; name: string; status: string };
}

function maskPhone(phone?: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7) return phone;
  return `${digits.slice(0, 3)} ••• ${digits.slice(-3)}`;
}

function formatClock(d: Date) {
  return {
    hm: d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false }),
    sec: d.toLocaleTimeString('vi-VN', { second: '2-digit' }).padStart(2, '0'),
    date: d.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }),
  };
}

function buildQrPayload(invoice: Invoice, remaining: number, branchName: string): string {
  return JSON.stringify({
    type: 'ATELIER_PAY',
    branch: branchName,
    invoiceCode: invoice.code,
    amount: remaining,
    currency: 'VND',
    note: `TT ${invoice.code}`,
  });
}

interface DeskQrPayload {
  token: string;
  branchId: number;
  expiresIn: number;
  expiresAt: string;
}

function DeskAttendanceQr({ branchId }: { branchId: number | null }) {
  const [qr, setQr] = useState<DeskQrPayload | null>(null);
  const [remainingSec, setRemainingSec] = useState(30);
  const [err, setErr] = useState<string | null>(null);

  const loadQr = useCallback(async () => {
    try {
      const next = await api<DeskQrPayload>('/tablet/attendance-qr', {
        query: branchId ? { branchId } : undefined,
      });
      setQr(next);
      setRemainingSec(next.expiresIn);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message || 'Không tạo được mã QR chấm công');
    }
  }, [branchId]);

  useEffect(() => {
    void loadQr();
    const rotate = window.setInterval(() => void loadQr(), 25_000);
    return () => window.clearInterval(rotate);
  }, [loadQr]);

  useEffect(() => {
    if (!qr) return;
    const endMs = Date.parse(qr.expiresAt);
    const tick = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((endMs - Date.now()) / 1000));
      setRemainingSec(left);
    }, 500);
    return () => window.clearInterval(tick);
  }, [qr]);

  if (err) return <ErrorAlert error={err} />;
  if (!qr) return <Loading label="Đang tạo mã QR động…" />;

  const pct = Math.max(0, Math.min(100, (remainingSec / qr.expiresIn) * 100));
  const tone = remainingSec <= 8 ? 'bad' : remainingSec <= 15 ? 'warn' : 'ok';
  const scanUrl = `${window.location.origin}/cham-cong-nhanh?t=${encodeURIComponent(qr.token)}`;

  return (
    <div className="kiosk-desk-qr">
      <div className="kiosk-qr-badges">
        <span className="badge ok">1 QR cho tất cả nhân viên</span>
        <span className="badge warn">Tự đổi mỗi {qr.expiresIn} giây</span>
      </div>

      <KioskQr value={scanUrl} size={276} />

      <div className="kiosk-countdown">
        <div className="kiosk-countdown-track">
          <div className={`kiosk-countdown-fill ${tone}`} style={{ width: `${pct}%` }} />
        </div>
        <div className="kiosk-countdown-label">
          <span>Tự làm mới sau <strong>{remainingSec}s</strong></span>
          <span className="muted">Chống chụp ảnh gửi về nhà</span>
        </div>
      </div>

      <p className="kiosk-qr-note">
        Mở camera điện thoại → quét mã QR → hệ thống tự nhận diện <strong>Vào ca / Ra ca</strong> theo đúng chi nhánh.
      </p>
    </div>
  );
}

function KioskQr({ value, size = 250 }: { value: string; size?: number }) {
  const [src, setSrc] = useState<string>('');
  useEffect(() => {
    let alive = true;
    import('qrcode')
      .then(({ toDataURL }) => toDataURL(value, { width: size * 2, margin: 2, color: { dark: '#141312', light: '#FFFFFF' } }))
      .then((url) => { if (alive) setSrc(url); })
      .catch(() => { if (alive) setSrc(''); });
    return () => { alive = false; };
  }, [value, size]);

  if (!src) {
    return <div className="kiosk-qr-box" style={{ width: size, height: size }}>Đang tạo QR…</div>;
  }
  return (
    <div className="kiosk-qr-box">
      <img src={src} width={size} height={size} alt="Mã QR thanh toán" />
    </div>
  );
}

/**
 * Màn hình Tablet hướng ra khách hàng tại quầy lễ tân (/man-hinh-quay).
 * Không có thanh menu hay nút điều hướng: toàn bộ nội dung hiển thị do lễ tân
 * hoặc chủ salon điều khiển từ trang /dieu-khien-tablet (đồng bộ realtime qua
 * BroadcastChannel + API /tablet/state).
 * Nhấn đúp logo góc trái (hoặc phím F) để bật/tắt toàn màn hình.
 */
export function DeskTabletPage() {
  const today = todayVN();
  const [now, setNow] = useState(() => new Date());
  const [state, setState] = useState<TabletState>(DEFAULT_TABLET_STATE);

  const profile = useLoad(() => api<BranchInfo>('/employees/me'), []);
  const chairs = useLoad(() => api<string[]>('/sessions/chairs/free'), []);
  const sessions = useLoad(() => api<Session[]>('/sessions'), []);
  const queue = useLoad(() => api<QueueEntry[]>('/walk-in-queue'), []);
  const invoices = useLoad(() => api<Invoice[]>('/invoices', { query: { date: today } }), [today]);
  const services = useServices();

  const [empCode, setEmpCode] = useState('');
  const [pin, setPin] = useState('');
  const [scanning, setScanning] = useState<'in' | 'out' | null>(null);
  const [punchResult, setPunchResult] = useState<{ mode: 'in' | 'out'; data: Punch } | null>(null);
  const punchAct = useAction();
  const clearTimerRef = useRef<number | null>(null);

  const branch = profile.data?.branch;
  const branchId = branch?.id ?? null;
  const branchName = branch?.name ?? 'Atelier Luxury Haircare';
  const branchReady = branch?.status === 'ACTIVE' && !profile.error;

  const syncRemote = useCallback(async () => {
    try {
      const next = await fetchTabletState(branchId);
      setState((prev) => (next.updatedAt >= prev.updatedAt ? next : prev));
    } catch {
      /* ignore transient network error */
    }
  }, [branchId]);

  const reloadData = useCallback(async () => {
    await Promise.allSettled([chairs.reload(), sessions.reload(), queue.reload(), invoices.reload()]);
  }, [chairs.reload, sessions.reload, queue.reload, invoices.reload]);

  useDeskRealtime(reloadData, () => true);

  // Sync theme pushed by receptionist
  useEffect(() => {
    document.documentElement.dataset.theme = state.theme;
  }, [state.theme]);

  // Listen instant local BroadcastChannel + poll backend for cross-device control
  useEffect(() => {
    void syncRemote();
    const unsub = subscribeTabletState((next) => {
      setState((prev) => (next.updatedAt >= prev.updatedAt ? next : prev));
    });
    const statePoll = window.setInterval(() => void syncRemote(), 2000);
    const dataPoll = window.setInterval(() => void reloadData(), 15_000);
    const tick = window.setInterval(() => setNow(new Date()), 1000);
    return () => {
      unsub();
      window.clearInterval(statePoll);
      window.clearInterval(dataPoll);
      window.clearInterval(tick);
    };
  }, [syncRemote, reloadData]);

  // Reset scanner when mode switches away from checkin
  useEffect(() => {
    if (state.mode !== 'checkin') {
      setScanning(null);
      setPunchResult(null);
    }
  }, [state.mode]);

  useEffect(() => {
    return () => { if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current); };
  }, []);

  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  }

  // Invoice selected by receptionist/owner (fallback to first unpaid)
  const allInvoices = invoices.data ?? [];
  const unpaidInvoices = useMemo(
    () => allInvoices.filter((i) => i.status === 'DRAFT' || i.status === 'PENDING'),
    [allInvoices],
  );
  const targetInvoiceSummary = useMemo(() => {
    if (state.invoiceId) {
      return allInvoices.find((i) => i.id === state.invoiceId) ?? null;
    }
    return unpaidInvoices[0] ?? allInvoices.find((i) => i.status === 'PAID') ?? null;
  }, [allInvoices, unpaidInvoices, state.invoiceId]);

  const activeInvDetail = useLoad(
    () => (state.mode === 'pay' && (state.invoiceId || targetInvoiceSummary?.id)
      ? api<Invoice>(`/invoices/${state.invoiceId ?? targetInvoiceSummary!.id}`)
      : Promise.resolve(null)),
    [state.mode, state.invoiceId, targetInvoiceSummary?.id, targetInvoiceSummary?.status, targetInvoiceSummary?.total],
  );

  const displayedInvoice = activeInvDetail.data ?? targetInvoiceSummary;
  const paidAmount = (displayedInvoice?.payments ?? [])
    .filter((p) => p.status === 'SUCCEEDED')
    .reduce((sum, p) => sum + p.amount, 0);
  const remaining = Math.max(0, (displayedInvoice?.total ?? 0) - paidAmount);

  const activeServices = useMemo(
    () => (services.data ?? []).filter((s) => s.status === 'ACTIVE'),
    [services.data],
  );

  const serviceGroups = useMemo(() => {
    const map = new Map<string, typeof activeServices>();
    for (const s of activeServices) {
      const list = map.get(s.category) ?? [];
      list.push(s);
      map.set(s.category, list);
    }
    return [...map.entries()];
  }, [activeServices]);

  function scheduleClearPunch() {
    if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
    clearTimerRef.current = window.setTimeout(() => setPunchResult(null), 6000);
  }

  async function submitPin(mode: 'in' | 'out') {
    if (!branchReady || punchAct.busy || !empCode.trim() || !/^\d{6}$/.test(pin)) return;
    setPunchResult(null);
    const saved = await punchAct.run(() =>
      api<Punch>(`/attendance/${mode === 'out' ? 'clock-out' : 'clock-in'}`, {
        body: { employeeCode: empCode.trim().toUpperCase(), pin },
      }),
    );
    setPin('');
    if (saved) {
      setEmpCode('');
      setPunchResult({ mode, data: saved });
      scheduleClearPunch();
    }
  }

  async function handleQrScan(qrToken: string) {
    if (!branchReady || !scanning || punchAct.busy) return;
    const mode = scanning;
    setScanning(null);
    setPunchResult(null);
    const saved = await punchAct.run(() =>
      api<Punch>(`/attendance/${mode === 'out' ? 'clock-out' : 'clock-in'}`, {
        body: { qrToken },
      }),
    );
    if (saved) {
      setEmpCode('');
      setPin('');
      setPunchResult({ mode, data: saved });
      scheduleClearPunch();
    }
  }

  function pressDigit(d: string) {
    if (punchAct.busy) return;
    setPin((prev) => (prev.length < 6 ? prev + d : prev));
  }

  const clock = formatClock(now);
  const freeChairCount = chairs.data?.length ?? 0;
  const activeSessionCount = (sessions.data ?? []).filter((s) => s.status === 'IN_SERVICE' || s.status === 'OPEN').length;
  const queueList = queue.data ?? [];

  return (
    <div className="kiosk-root pure">
      {/* Subtle brand corner only — double-click to toggle fullscreen */}
      <div className="kiosk-corner" onDoubleClick={toggleFullscreen} title="Nhấn đúp để bật/tắt toàn màn hình">
        <span className="kiosk-mark">A</span>
        <div>
          <div className="kiosk-brand-name">Atelier Luxury Haircare</div>
          <div className="kiosk-brand-sub">{branchName}</div>
        </div>
      </div>

      <div className="kiosk-corner-clock" aria-hidden="true">
        {clock.hm}
      </div>

      <main className="kiosk-main pure">
        {/* --- MODE: HOME (CHÀO MỪNG) --- */}
        {state.mode === 'home' && (
          <div className={`kiosk-home-pure${state.showQueue && queueList.length > 0 ? ' with-queue' : ''}`}>
            <section className="kiosk-hero pure">
              <div className="eyebrow">Xin chào quý khách</div>
              <h1 className="kiosk-hero-title">Chào mừng đến với {branchName}</h1>
              <div className="kiosk-big-clock">
                <span>{clock.hm}</span>
                <span className="kiosk-big-sec">:{clock.sec}</span>
              </div>
              <div className="kiosk-hero-date">{clock.date}</div>

              <div className="kiosk-stat-row pure">
                <div className="kiosk-stat">
                  <span className="kiosk-stat-val ok">{freeChairCount}</span>
                  <span className="kiosk-stat-label">Ghế trống sẵn sàng</span>
                </div>
                <div className="kiosk-stat">
                  <span className="kiosk-stat-val">{activeSessionCount}</span>
                  <span className="kiosk-stat-label">Khách đang phục vụ</span>
                </div>
                <div className="kiosk-stat">
                  <span className="kiosk-stat-val gold">{queueList.length}</span>
                  <span className="kiosk-stat-label">Khách đang chờ</span>
                </div>
              </div>
            </section>

            {state.showQueue && queueList.length > 0 && (
              <aside className="kiosk-queue-card pure">
                <div className="kiosk-queue-head">
                  <span>Hàng chờ hiện tại ({queueList.length})</span>
                  <span className="muted">Cập nhật tự động</span>
                </div>
                <div className="kiosk-queue-list">
                  {queueList.slice(0, 6).map((q, idx) => (
                    <div key={q.id} className="kiosk-queue-row">
                      <span className="kiosk-queue-num">#{idx + 1}</span>
                      <span className="kiosk-queue-name">{q.name}</span>
                      <span className="kiosk-queue-meta">{maskPhone(q.phone) || time(q.createdAt)}</span>
                    </div>
                  ))}
                </div>
              </aside>
            )}
          </div>
        )}

        {/* --- MODE: PAY (THANH TOÁN & QR) --- */}
        {state.mode === 'pay' && (
          <div className="kiosk-pay-wrap">
            {!displayedInvoice ? (
              <div className="kiosk-empty-card">
                <div className="eyebrow">Atelier Luxury Haircare</div>
                <div className="kiosk-empty-title">Chờ lễ tân gửi hóa đơn</div>
                <p className="muted">Số tiền và mã QR thanh toán sẽ tự động hiển thị tại đây.</p>
              </div>
            ) : (
              <div className="kiosk-pay-grid">
                <section className="kiosk-bill-card">
                  <div className="kiosk-bill-head">
                    <div>
                      <div className="eyebrow">Hóa đơn {displayedInvoice.code}</div>
                      <h2 className="kiosk-bill-customer">
                        {customerName(displayedInvoice.customer, displayedInvoice.session?.walkInName)}
                      </h2>
                    </div>
                    <span className={`badge ${displayedInvoice.status === 'PAID' ? 'ok' : 'warn'}`}>
                      {displayedInvoice.status === 'PAID' ? 'Đã thanh toán' : 'Chờ thanh toán'}
                    </span>
                  </div>

                  <div className="kiosk-bill-items">
                    {(displayedInvoice.items ?? []).length === 0 ? (
                      <Loading label="Đang tải chi tiết dịch vụ…" />
                    ) : (
                      (displayedInvoice.items ?? []).map((it) => (
                        <div key={it.id} className="kiosk-bill-row">
                          <div>
                            <div className="kiosk-bill-desc">{it.description}</div>
                            {it.quantity > 1 && <div className="kiosk-bill-qty">{it.quantity} × {vnd(it.unitPrice)}</div>}
                          </div>
                          <div className="kiosk-bill-price">{vnd(it.unitPrice * it.quantity - it.discount)}</div>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="kiosk-bill-totals">
                    <div className="kiosk-total-line">
                      <span>Tạm tính</span>
                      <span>{vnd(displayedInvoice.subtotal)}</span>
                    </div>
                    {displayedInvoice.discountTotal > 0 && (
                      <div className="kiosk-total-line discount">
                        <span>Giảm giá</span>
                        <span>−{vnd(displayedInvoice.discountTotal)}</span>
                      </div>
                    )}
                    {paidAmount > 0 && (
                      <div className="kiosk-total-line ok">
                        <span>Đã thanh toán</span>
                        <span>{vnd(paidAmount)}</span>
                      </div>
                    )}
                    <div className="kiosk-grand-total">
                      <span>{displayedInvoice.status === 'PAID' ? 'Tổng hóa đơn' : 'Số tiền cần thanh toán'}</span>
                      <span className="kiosk-grand-num">
                        {vnd(displayedInvoice.status === 'PAID' ? displayedInvoice.total : remaining)}
                      </span>
                    </div>
                  </div>
                </section>

                <section className="kiosk-qr-card">
                  {displayedInvoice.status === 'PAID' ? (
                    <div className="kiosk-paid-done">
                      <div className="kiosk-paid-check">✓</div>
                      <h3>Cảm ơn quý khách!</h3>
                      <p className="muted">Hóa đơn <strong>{displayedInvoice.code}</strong> đã được thanh toán đầy đủ.</p>
                      <div className="kiosk-paid-amt">{vnd(displayedInvoice.total)}</div>
                    </div>
                  ) : (
                    <>
                      <div className="eyebrow">Quét mã để thanh toán</div>
                      <KioskQr value={buildQrPayload(displayedInvoice, remaining, branchName)} size={252} />
                      <div className="kiosk-qr-amt">{vnd(remaining)}</div>
                      <div className="kiosk-qr-info">
                        <div><span>Nội dung CK</span><strong>TT {displayedInvoice.code}</strong></div>
                        <div><span>Chi nhánh</span><strong>{branchName}</strong></div>
                      </div>
                      <p className="kiosk-qr-note">
                        Quý khách vui lòng kiểm tra đúng số tiền trước khi xác nhận chuyển khoản.
                      </p>
                    </>
                  )}
                </section>
              </div>
            )}
          </div>
        )}

        {/* --- MODE: CHECKIN (CHẤM CÔNG QR & PIN) --- */}
        {state.mode === 'checkin' && (
          <div className="kiosk-checkin-wrap">
            {!branchReady && !profile.loading && (
              <ErrorAlert error="Quầy chưa thuộc chi nhánh đang hoạt động." />
            )}

            {punchResult ? (
              <div className="kiosk-punch-success" role="status">
                <div className="kiosk-paid-check">✓</div>
                <h2>{punchResult.mode === 'in' ? 'Chấm công vào ca thành công' : 'Chấm công ra ca thành công'}</h2>
                <p className="kiosk-punch-time">
                  {dateTime(punchResult.mode === 'in' ? punchResult.data.checkedInAt : punchResult.data.checkedOutAt ?? punchResult.data.checkedInAt)}
                </p>
                {punchResult.mode === 'in' && punchResult.data.late && <span className="badge warn">Đi muộn</span>}
                {punchResult.mode === 'out' && punchResult.data.early && <span className="badge warn">Về sớm</span>}
              </div>
            ) : (
              <div className="kiosk-checkin-grid dynamic">
                <section className="kiosk-qr-scan-card center">
                  <div className="eyebrow">Chấm công bằng điện thoại</div>
                  <h2>Quét mã QR tại quầy</h2>
                  <DeskAttendanceQr branchId={branchId} />
                </section>

                <section className="kiosk-pin-card">
                  <div className="eyebrow">Dự phòng · Không có điện thoại</div>
                  <h2>Nhập mã NV &amp; PIN</h2>

                  <input
                    className="input kiosk-code-input"
                    placeholder="Mã NV (vd: ST-001)"
                    maxLength={20}
                    value={empCode}
                    onChange={(e) => setEmpCode(e.target.value.toUpperCase())}
                    autoComplete="off"
                  />

                  <div className="kiosk-pin-dots" aria-label={`Đã nhập ${pin.length} trên 6 số PIN`}>
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                      <span key={i} className={`kiosk-pin-dot${i < pin.length ? ' filled' : ''}`} />
                    ))}
                  </div>

                  <div className="kiosk-keypad">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                      <button key={d} type="button" className="kiosk-key" onClick={() => pressDigit(d)}>{d}</button>
                    ))}
                    <button type="button" className="kiosk-key fn" onClick={() => setPin('')}>Xóa</button>
                    <button type="button" className="kiosk-key" onClick={() => pressDigit('0')}>0</button>
                    <button type="button" className="kiosk-key fn" onClick={() => setPin((p) => p.slice(0, -1))}>⌫</button>
                  </div>

                  <div className="kiosk-pin-actions">
                    <button
                      type="button"
                      className="btn btn-gold kiosk-big-btn"
                      disabled={!branchReady || punchAct.busy || !empCode.trim() || pin.length !== 6}
                      onClick={() => void submitPin('in')}
                    >
                      Vào ca
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline kiosk-big-btn"
                      disabled={!branchReady || punchAct.busy || !empCode.trim() || pin.length !== 6}
                      onClick={() => void submitPin('out')}
                    >
                      Ra ca
                    </button>
                  </div>

                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={!branchReady || punchAct.busy || !!scanning}
                    onClick={() => setScanning('in')}
                  >
                    Hoặc quét QR cá nhân của nhân viên bằng camera Tablet
                  </button>
                  {scanning && (
                    <div className="kiosk-scanner-frame">
                      <AttendanceQrScanner
                        key={scanning}
                        checkout={scanning === 'out'}
                        onScan={handleQrScan}
                        onClose={() => setScanning(null)}
                      />
                    </div>
                  )}
                </section>
              </div>
            )}

            <ErrorAlert error={punchAct.error} />
          </div>
        )}

        {/* --- MODE: MENU (BẢNG GIÁ) --- */}
        {state.mode === 'menu' && (
          <div className="kiosk-menu-wrap">
            <div className="kiosk-menu-head">
              <div>
                <div className="eyebrow">Atelier Luxury Haircare</div>
                <h2>Bảng giá dịch vụ niêm yết</h2>
              </div>
              <span className="muted">Đã bao gồm tư vấn dáng tóc cùng Stylist</span>
            </div>

            {services.loading && !services.data ? (
              <Loading label="Đang tải bảng giá…" />
            ) : (
              <div className="kiosk-menu-grid">
                {serviceGroups.map(([cat, list]) => (
                  <section key={cat} className="kiosk-menu-cat">
                    <h3 className="kiosk-cat-title">{cat}</h3>
                    {list.map((s) => (
                      <div key={s.id} className="kiosk-svc-row">
                        <div>
                          <div className="kiosk-svc-name">{s.name}</div>
                          <div className="kiosk-svc-meta">{s.durationMinutes} phút</div>
                        </div>
                        <div className="kiosk-svc-price">
                          {s.priceFrom ? `Từ ${vnd(s.basePrice)}` : vnd(s.basePrice)}
                        </div>
                      </div>
                    ))}
                  </section>
                ))}
              </div>
            )}
          </div>
        )}

        {/* --- MODE: MESSAGE (THÔNG BÁO / MỜI KHÁCH) --- */}
        {state.mode === 'message' && (
          <div className="kiosk-message-card">
            <div className="eyebrow">{branchName}</div>
            <h1 className="kiosk-message-title">{state.messageTitle || 'Xin mời quý khách'}</h1>
            {state.messageBody && <p className="kiosk-message-body">{state.messageBody}</p>}
          </div>
        )}
      </main>
    </div>
  );
}
