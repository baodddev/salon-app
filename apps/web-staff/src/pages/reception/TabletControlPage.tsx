import { FormEvent, useEffect, useState } from 'react';
import { api } from '@salon/shared/api';
import { INVOICE_STATUS, todayVN, vnd } from '@salon/shared/format';
import {
  DEFAULT_TABLET_STATE,
  fetchTabletState,
  pushTabletState,
  subscribeTabletState,
  TABLET_MODE_LABEL,
  type TabletMode,
  type TabletState,
} from '../../lib/tabletControl';
import type { Invoice } from '../../lib/types';
import { customerName, useAction, useLoad } from '../../lib/util';
import { ErrorAlert, OkAlert, PageHead, StatusBadge } from '../../components/ui';
import './desk-tablet.css';

const QUICK_MESSAGES = [
  { title: 'Mời quý khách vào ghế', body: 'Stylist đã sẵn sàng phục vụ quý khách.' },
  { title: 'Xin vui lòng chờ ít phút', body: 'Atelier đang chuẩn bị ghế và mời quý khách dùng trà.' },
  { title: 'Cảm ơn quý khách!', body: 'Hẹn gặp lại quý khách tại Atelier Luxury Haircare.' },
];

/**
 * Bảng điều khiển Tablet quầy lễ tân (/dieu-khien-tablet).
 * Lễ tân / Chủ salon chọn chế độ hiển thị, đẩy hóa đơn cần thanh toán + QR,
 * bật chấm công QR, bảng giá hoặc gửi lời nhắn trực tiếp lên màn hình /man-hinh-quay.
 */
export function TabletControlPage() {
  const today = todayVN();
  const [state, setState] = useState<TabletState>(DEFAULT_TABLET_STATE);
  const [msgTitle, setMsgTitle] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const act = useAction();

  const invoices = useLoad(() => api<Invoice[]>('/invoices', { query: { date: today } }), [today]);
  const allInvoices = invoices.data ?? [];
  const unpaidInvoices = allInvoices.filter((i) => i.status === 'DRAFT' || i.status === 'PENDING');
  const paidInvoices = allInvoices.filter((i) => i.status === 'PAID').slice(0, 6);

  useEffect(() => {
    let alive = true;
    fetchTabletState()
      .then((s) => {
        if (!alive) return;
        setState(s);
        setMsgTitle(s.messageTitle);
        setMsgBody(s.messageBody);
      })
      .catch(() => { /* ignore */ });
    const unsub = subscribeTabletState((s) => setState(s));
    return () => { alive = false; unsub(); };
  }, []);

  async function apply(
    patch: Parameters<typeof pushTabletState>[0],
    okText: string,
  ) {
    const saved = await act.run(() => pushTabletState(patch), okText);
    if (saved) setState(saved);
  }

  function openTabletWindow() {
    window.open('/man-hinh-quay', 'atelier-tablet', 'noopener,noreferrer');
  }

  async function sendMessage(e: FormEvent) {
    e.preventDefault();
    if (!msgTitle.trim()) return act.setError('Nhập tiêu đề lời nhắn hiển thị lên tablet');
    await apply(
      { mode: 'message', messageTitle: msgTitle.trim(), messageBody: msgBody.trim() },
      'Đã hiển thị lời nhắn lên Tablet',
    );
  }

  const modes: { id: TabletMode; desc: string }[] = [
    { id: 'home', desc: 'Lời chào, đồng hồ lớn, số ghế trống & hàng chờ.' },
    { id: 'pay', desc: 'Hiển thị hóa đơn đang chọn & mã QR chuyển khoản.' },
    { id: 'checkin', desc: 'Cho nhân viên quét QR hoặc nhập PIN 6 số vào/ra ca.' },
    { id: 'menu', desc: 'Bảng giá dịch vụ niêm yết cho khách ngồi chờ xem.' },
    { id: 'message', desc: 'Thông báo cỡ lớn mời khách vào ghế hoặc lời chào.' },
  ];

  return (
    <div className="page stack">
      <PageHead
        title="Điều khiển màn hình Tablet"
        sub="Màn hình hướng ra khách (/man-hinh-quay) không hiện menu điều hướng — toàn bộ nội dung do lễ tân và chủ salon điều khiển tại đây."
        actions={
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => invoices.reload()}>
              Tải lại hóa đơn
            </button>
            <button type="button" className="btn btn-gold" onClick={openTabletWindow}>
              Mở cửa sổ Tablet ↗
            </button>
          </div>
        }
      />

      <ErrorAlert error={act.error} />
      <OkAlert message={act.message} />

      {/* Current live status strip */}
      <div className="card row between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div className="stack" style={{ gap: 4 }}>
          <span className="eyebrow">Đang hiển thị trên Tablet</span>
          <strong style={{ fontSize: 18 }}>
            {TABLET_MODE_LABEL[state.mode]}
            {state.mode === 'pay' && state.invoiceId ? ` · HĐ #${state.invoiceId}` : ''}
          </strong>
          {state.updatedBy && (
            <span className="muted" style={{ fontSize: 12.5 }}>
              Cập nhật bởi {state.updatedBy}
            </span>
          )}
        </div>

        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-outline"
            disabled={act.busy}
            onClick={() => void apply({ theme: state.theme === 'dark' ? 'light' : 'dark' }, `Đã đổi Tablet sang giao diện ${state.theme === 'dark' ? 'Sáng' : 'Tối'}`)}
          >
            Giao diện Tablet: {state.theme === 'dark' ? 'Tối' : 'Sáng'}
          </button>
          <button
            type="button"
            className="btn btn-outline"
            disabled={act.busy}
            onClick={() => void apply({ showQueue: !state.showQueue }, state.showQueue ? 'Đã ẩn hàng chờ trên Tablet' : 'Đã hiện hàng chờ trên Tablet')}
          >
            Hàng chờ: {state.showQueue ? 'Đang hiện' : 'Đang ẩn'}
          </button>
        </div>
      </div>

      {/* Mode selector grid */}
      <section className="stack" style={{ gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>Chọn chế độ hiển thị</h2>
        <div className="tc-mode-grid">
          {modes.map((m) => {
            const active = state.mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                className={`tc-mode-card${active ? ' active' : ''}`}
                disabled={act.busy}
                onClick={() => void apply({ mode: m.id }, `Đã chuyển Tablet sang: ${TABLET_MODE_LABEL[m.id]}`)}
              >
                <div className="row between" style={{ width: '100%' }}>
                  <strong>{TABLET_MODE_LABEL[m.id]}</strong>
                  {active && <span className="badge ok">Đang chiếu</span>}
                </div>
                <span className="muted" style={{ fontSize: 13 }}>{m.desc}</span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="tc-two-col">
        {/* Push invoice to payment screen */}
        <section className="card stack">
          <div className="row between">
            <h2 style={{ margin: 0, fontSize: 16 }}>Đẩy hóa đơn lên màn hình Thanh toán</h2>
            <span className="muted" style={{ fontSize: 12.5 }}>{unpaidInvoices.length} chờ thanh toán</span>
          </div>

          {unpaidInvoices.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>Hôm nay chưa có hóa đơn nào chờ thanh toán.</p>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              {unpaidInvoices.map((inv) => {
                const isShowing = state.mode === 'pay' && state.invoiceId === inv.id;
                return (
                  <div key={inv.id} className="tc-inv-row">
                    <div>
                      <div style={{ fontWeight: 600 }}>
                        {inv.code} · {customerName(inv.customer, inv.session?.walkInName)}
                      </div>
                      <div className="row" style={{ gap: 8, marginTop: 2 }}>
                        <strong style={{ color: 'var(--gold)' }}>{vnd(inv.total)}</strong>
                        <StatusBadge map={INVOICE_STATUS} value={inv.status} />
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`btn ${isShowing ? 'btn-outline' : 'btn-gold'}`}
                      disabled={act.busy}
                      onClick={() => void apply({ mode: 'pay', invoiceId: inv.id }, `Đang hiện ${inv.code} & QR trên Tablet`)}
                    >
                      {isShowing ? 'Đang chiếu' : 'Đẩy lên Tablet'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {paidInvoices.length > 0 && (
            <>
              <div className="eyebrow" style={{ marginTop: 6 }}>Hóa đơn đã thanh toán hôm nay (chiếu xác nhận)</div>
              <div className="stack" style={{ gap: 8 }}>
                {paidInvoices.map((inv) => (
                  <div key={inv.id} className="tc-inv-row">
                    <div>
                      <span style={{ fontWeight: 600 }}>{inv.code}</span> · {customerName(inv.customer, inv.session?.walkInName)} · {vnd(inv.total)}
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={act.busy}
                      onClick={() => void apply({ mode: 'pay', invoiceId: inv.id }, `Đã hiện biên nhận ${inv.code} trên Tablet`)}
                    >
                      Chiếu biên nhận
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* Custom message / call customer */}
        <section className="card stack">
          <h2 style={{ margin: 0, fontSize: 16 }}>Gửi lời nhắn / Mời khách lên Tablet</h2>
          <form className="stack" onSubmit={sendMessage}>
            <label className="field">
              <span className="label">Tiêu đề cỡ lớn</span>
              <input
                className="input"
                maxLength={80}
                placeholder="Vd: Mời chị Lan vào ghế số 2"
                value={msgTitle}
                onChange={(e) => setMsgTitle(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="label">Nội dung phụ (tùy chọn)</span>
              <textarea
                className="input"
                rows={3}
                maxLength={240}
                placeholder="Vd: Stylist Minh Anh đã sẵn sàng đón quý khách."
                value={msgBody}
                onChange={(e) => setMsgBody(e.target.value)}
              />
            </label>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button type="submit" className="btn btn-gold" disabled={act.busy}>
                Hiển thị lời nhắn ngay
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={act.busy}
                onClick={() => void apply({ mode: 'home' }, 'Đã đưa Tablet về Trang chủ')}
              >
                Về trang chủ chào mừng
              </button>
            </div>
          </form>

          <div className="eyebrow" style={{ marginTop: 4 }}>Mẫu nhanh</div>
          <div className="stack" style={{ gap: 6 }}>
            {QUICK_MESSAGES.map((qm) => (
              <button
                key={qm.title}
                type="button"
                className="tc-quick-msg"
                disabled={act.busy}
                onClick={() => {
                  setMsgTitle(qm.title);
                  setMsgBody(qm.body);
                  void apply({ mode: 'message', messageTitle: qm.title, messageBody: qm.body }, 'Đã hiển thị mẫu lời nhắn lên Tablet');
                }}
              >
                <strong>{qm.title}</strong>
                <span className="muted" style={{ fontSize: 12.5 }}>{qm.body}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
