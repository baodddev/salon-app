import { FormEvent, useEffect, useReducer, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { useAuth } from '@salon/shared/auth';
import { dateTime, INVOICE_STATUS, time, vnd } from '@salon/shared/format';
import { PAYMENT_METHOD_LABEL, PAYMENT_STATUS } from '../../lib/labels';
import { customerName, useAction, useLoad } from '../../lib/util';
import { useProducts } from '../../lib/data';
import type { Employee, Invoice, InvoiceItem, LoyaltySummary, Payment, ServicePackage } from '../../lib/types';
import { Modal } from '../../components/Overlay';
import { ErrorAlert, Loading, OkAlert, PageHead, Segmented, StatusBadge } from '../../components/ui';
import { assignmentText } from './SessionsPage';
import { pushTabletState } from '../../lib/tabletControl';
import { INITIAL_INVOICE_DETAIL_STATE, invoiceDetailReducer } from './invoice-detail-state';

/** Số tiền khách đã trả thật (tiền mặt, chuyển khoản) trừ phần đã hoàn; cọc không tính (khớp InvoiceRules.cashPaid ở API). */
function refundableAmount(payments: Payment[]): number {
  return payments.filter((p) => p.status === 'SUCCEEDED' && p.method !== 'DEPOSIT').reduce((t, p) => t + p.amount, 0);
}

/** Số tiền có dấu: "−50.000 ₫" cho giảm, "50.000 ₫" cho tăng. */
const signedVnd = (n: number) => (n < 0 ? `−${vnd(-n)}` : vnd(n));

function itemNote(it: InvoiceItem, pointsAdjustmentItemId?: number | null): string {
  if (it.type === 'PRODUCT') return 'Sản phẩm bán lẻ';
  if (it.type === 'PACKAGE') return 'Gói dịch vụ · có hiệu lực khi thanh toán đủ';
  if (it.type === 'PACKAGE_USE') return 'Dùng gói trả trước · bỏ dòng để trả lại lần dùng';
  if (it.type === 'VOUCHER') return 'Voucher quà tặng · bỏ dòng để trả lại voucher';
  if (it.type === 'ADJUSTMENT' && pointsAdjustmentItemId && it.id === pointsAdjustmentItemId) return 'Đổi điểm thành viên · bỏ dòng để hoàn lại điểm';
  if (it.type === 'ADJUSTMENT') return it.unitPrice < 0 ? 'Điều chỉnh · giảm giá' : 'Điều chỉnh · phụ thu';
  return 'Dịch vụ · giá đã chốt';
}

/** In hóa đơn: hộp thoại in của trình duyệt có "Lưu thành PDF"; đặt tên tài liệu theo mã hóa đơn để file PDF có tên đúng. */
function printInvoice(code: string) {
  const title = document.title;
  document.title = `Hoa-don-${code}`;
  window.print();
  document.title = title;
}

/** Màn POS: dòng hóa đơn, thêm sản phẩm, điều chỉnh, thanh toán tiền mặt / chuyển khoản, hủy kèm hoàn tiền. */
export function InvoiceDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const inv = useLoad(() => api<Invoice>(`/invoices/${id}`), [id]);
  const products = useProducts('RETAIL');
  const act = useAction();
  const [form, dispatch] = useReducer(invoiceDetailReducer, INITIAL_INVOICE_DETAIL_STATE);
  const { productId, qty, method, amount, reference, seen, cancelOpen, adjKind, adjDesc, adjAmount, packageId, voucherCode, redeemPoints } = form;
  const packages = useLoad(() => api<ServicePackage[]>('/packages'), []);
  const employees = useLoad(() => api<Employee[]>('/employees'), []);
  const [tipInput, setTipInput] = useState('');
  const [tipRecipientId, setTipRecipientId] = useState('');

  const invoice = inv.data;
  const loyaltyCustomerId = invoice?.customer && !invoice.customer.isAnonymous ? invoice.customer.id : null;
  const loyalty = useLoad(
    () => (loyaltyCustomerId ? api<LoyaltySummary>(`/loyalty/customers/${loyaltyCustomerId}`) : Promise.resolve(null)),
    [loyaltyCustomerId],
  );
  useEffect(() => {
    if (invoice) {
      setTipInput(invoice.tipAmount ? String(invoice.tipAmount) : '');
      setTipRecipientId(invoice.tipRecipientId ? String(invoice.tipRecipientId) : '');
    }
  }, [invoice?.id, invoice?.tipAmount, invoice?.tipRecipientId]);
  const paidAmount = (invoice?.payments ?? []).filter((p) => p.status === 'SUCCEEDED').reduce((t, p) => t + p.amount, 0);
  const remaining = Math.max(0, (invoice?.total ?? 0) - paidAmount);
  useEffect(() => dispatch({ type: 'SET', patch: { amount: String(remaining) } }), [remaining]);

  if (inv.loading && !invoice) return <div className="page"><Loading /></div>;
  if (!invoice) return <div className="page"><ErrorAlert error={inv.error ?? 'Không tìm thấy hóa đơn'} /></div>;

  const editable = invoice.status === 'DRAFT' || invoice.status === 'PENDING';
  const isOwner = user?.role === 'OWNER';
  // Hóa đơn đã PAID (đã chốt hoa hồng, trừ kho) chỉ chủ salon được hủy (BR-10).
  const cancellable = editable || (invoice.status === 'PAID' && isOwner);
  const reissuable = invoice.status === 'CANCELLED' && invoice.session?.status === 'AWAITING_PAYMENT';
  const pending = invoice.payments.filter((p) => p.status === 'PROCESSING' || p.status === 'INITIATED');
  const sessionItems = invoice.session?.items ?? [];
  const update = (r: Invoice | { invoice: Invoice } | undefined) => {
    if (!r) return;
    inv.setData('invoice' in r ? r.invoice : r);
  };

  async function addProduct(e: FormEvent) {
    e.preventDefault();
    if (!productId) return act.setError('Chọn sản phẩm');
    update(await act.run(() => api<Invoice>(`/invoices/${invoice!.id}/products`, { body: { productId, quantity: qty } }), 'Đã thêm sản phẩm'));
    dispatch({ type: 'RESET_PRODUCT' });
  }

  async function pay(e: FormEvent) {
    e.preventDefault();
    const amt = Number(amount);
    if (!amt || amt <= 0) return act.setError('Số tiền phải lớn hơn 0');
    if (method === 'TRANSFER' && !reference.trim()) return act.setError('Nhập mã giao dịch chuyển khoản để chống ghi nhận trùng');
    const r = await act.run(
      () =>
        api<{ invoice: Invoice; payment: Payment; duplicate: boolean }>(`/invoices/${invoice!.id}/payments`, {
          body: { method, amount: amt, reference: method === 'TRANSFER' ? reference.trim() : undefined, confirmed: method === 'TRANSFER' ? seen : undefined },
        }),
      (x) =>
        x.duplicate
          ? 'Giao dịch này đã được ghi nhận trước đó — không cộng doanh thu lần hai.'
          : x.invoice.status === 'PAID'
            ? 'Đã thanh toán đủ. Hoa hồng đã được chốt.'
            : x.payment.status === 'PROCESSING'
              ? 'Đã ghi nhận chuyển khoản, chờ xác nhận tiền về.'
              : 'Đã ghi nhận thanh toán.',
    );
    update(r);
    if (r) {
      dispatch({ type: 'RESET_PAYMENT' });
    }
  }

  async function addAdjustment(e: FormEvent) {
    e.preventDefault();
    const value = Number(adjAmount);
    if (!adjDesc.trim()) return act.setError('Nhập mô tả cho dòng điều chỉnh');
    if (!Number.isInteger(value) || value <= 0) return act.setError('Số tiền điều chỉnh phải là số nguyên lớn hơn 0');
    const amount = adjKind === 'DISCOUNT' ? -value : value;
    const r = await act.run(
      () => api<Invoice>(`/invoices/${invoice!.id}/adjustments`, { body: { description: adjDesc.trim(), amount } }),
      (x) => `Đã ${amount < 0 ? 'giảm' : 'phụ thu'} ${vnd(value)}. Tổng mới ${vnd(x.total)}.`,
    );
    update(r);
    if (r) {
      dispatch({ type: 'RESET_ADJUSTMENT' });
    }
  }

  async function sellPackage(e: FormEvent) {
    e.preventDefault();
    if (!packageId) return act.setError('Chọn gói dịch vụ');
    const r = await act.run(() => api<Invoice>(`/invoices/${invoice!.id}/packages`, { body: { packageId } }), 'Đã thêm gói vào hóa đơn. Khách nhận gói khi thanh toán đủ.');
    update(r);
    if (r) dispatch({ type: 'RESET_PACKAGE' });
  }

  async function applyVoucher(e: FormEvent) {
    e.preventDefault();
    if (!voucherCode.trim()) return act.setError('Nhập mã voucher');
    const r = await act.run(() => api<Invoice>(`/invoices/${invoice!.id}/vouchers`, { body: { code: voucherCode.trim() } }), (x) => `Đã áp voucher. Tổng mới ${vnd(x.total)}.`);
    update(r);
    if (r) dispatch({ type: 'RESET_VOUCHER' });
  }

  async function submitRedeemPoints(e: FormEvent) {
    e.preventDefault();
    const pts = Number(redeemPoints);
    if (!Number.isInteger(pts) || pts <= 0) return act.setError('Số điểm đổi phải là số nguyên dương');
    const r = await act.run(
      () => api<{ invoice: Invoice; loyalty: LoyaltySummary; redeemed: { points: number; discount: number } }>(
        `/invoices/${invoice!.id}/redeem-points`,
        { body: { points: pts } },
      ),
      (x) => `Đã đổi ${x.redeemed.points} điểm, giảm ${vnd(x.redeemed.discount)}. Tổng mới ${vnd(x.invoice.total)}.`,
    );
    if (r) {
      inv.setData(r.invoice);
      loyalty.setData(r.loyalty);
      dispatch({ type: 'RESET_REDEEM' });
    }
  }

  async function newInvoice() {
    const r = await act.run(() => api<Invoice>(`/sessions/${invoice!.session!.id}/invoice`, { method: 'POST' }));
    if (r) navigate(`/hoa-don/${r.id}`);
  }

  async function reopenSession() {
    const r = await act.run(() => api(`/sessions/${invoice!.session!.id}/reopen`, { method: 'POST' }));
    if (r) navigate('/phuc-vu');
  }

  async function resolve(p: Payment, success: boolean) {
    update(await act.run(() => api<{ invoice: Invoice }>(`/payments/${p.id}/resolve`, { body: { success } }), success ? 'Đã xác nhận tiền về' : 'Đã đánh dấu giao dịch thất bại'));
  }

  async function saveTip(e: FormEvent) {
    e.preventDefault();
    const amt = tipInput.trim() ? Number(tipInput) : 0;
    if (!Number.isInteger(amt) || amt < 0) return act.setError('Tiền tip phải là số nguyên không âm');
    const r = await act.run(
      () => api<Invoice>(`/invoices/${invoice!.id}/tip`, { body: { amount: amt, recipientId: tipRecipientId ? Number(tipRecipientId) : null } }),
      `Đã ghi nhận tip ${vnd(amt)}`,
    );
    update(r);
  }

  return (
    <div className="page stack print-invoice">
      <div className="print-only">
        <strong className="display">Atelier{invoice.branch ? ` · ${invoice.branch.name}` : ''}</strong>
        {invoice.branch?.address && <div className="small">{invoice.branch.address}</div>}
      </div>
      <PageHead
        eyebrow={<Link to="/hoa-don">‹ Danh sách hóa đơn</Link>}
        title={`Hóa đơn ${invoice.code}`}
        actions={
          <>
            <button
              type="button"
              className="btn btn-gold btn-sm"
              disabled={act.busy}
              onClick={() => void act.run(() => pushTabletState({ mode: 'pay', invoiceId: invoice.id }), `Đã đẩy hóa đơn ${invoice.code} & QR lên Tablet`)}
            >
              Hiện trên Tablet
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => printInvoice(invoice.code)}>In hóa đơn / Lưu PDF</button>
            <StatusBadge map={INVOICE_STATUS} value={invoice.status} />
          </>
        }
      />
      <ErrorAlert error={act.error} />
      <OkAlert message={act.message} />

      <div className="two-col">
        <section className="card stack" aria-label="Chi tiết hóa đơn">
          <div className="spread">
            <div className="stack" style={{ gap: 2 }}>
              <div className="row" style={{ gap: 8 }}>
                <strong className="display big-name">{customerName(invoice.customer, invoice.session?.walkInName)}</strong>
                {invoice.customer?.isMember && <span className="badge gold">Thành viên</span>}
              </div>
              <span className="muted small">
                Lập {dateTime(invoice.createdAt)}
                {invoice.session ? ` · phiên ${invoice.session.code}` : ''}
                {invoice.paidAt ? ` · thanh toán ${time(invoice.paidAt)}` : ''}
              </span>
            </div>
          </div>

          <div className="line-list">
            {invoice.items.map((it) => {
              const si = it.type === 'SERVICE' ? sessionItems.find((x) => x.id === it.refId) : undefined;
              return (
                <div key={it.id} className="line">
                  <div className="stack" style={{ gap: 2, minWidth: 0 }}>
                    <span>
                      {it.description}
                      {it.quantity > 1 ? ` × ${it.quantity}` : ''}
                    </span>
                    <span className="muted small">
                      {si ? assignmentText(si) : itemNote(it, invoice.pointsAdjustmentItemId)}
                      {it.discount > 0 ? ` · giảm ${vnd(it.discount)}` : ''}
                    </span>
                  </div>
                  <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                    <span className="num">{signedVnd(it.unitPrice * it.quantity)}</span>
                    {editable && it.type !== 'SERVICE' && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm icon-btn"
                        aria-label={`Bỏ ${it.description}`}
                        disabled={act.busy}
                        onClick={async () => {
                          const isPointsLine = !!invoice.pointsAdjustmentItemId && it.id === invoice.pointsAdjustmentItemId;
                          const msg = it.type === 'PRODUCT'
                            ? 'Đã bỏ sản phẩm'
                            : it.type === 'PACKAGE'
                              ? 'Đã bỏ gói'
                              : it.type === 'PACKAGE_USE' || it.type === 'VOUCHER'
                                ? 'Đã bỏ dòng và trả lại gói/voucher'
                                : isPointsLine
                                  ? 'Đã bỏ dòng đổi điểm và hoàn lại điểm cho khách'
                                  : 'Đã bỏ dòng điều chỉnh';
                          const r = await act.run(() => api<Invoice>(`/invoices/${invoice.id}/items/${it.id}/remove`, { method: 'POST' }), msg);
                          update(r);
                          if (r && isPointsLine) void loyalty.reload();
                        }}
                      >
                        <span aria-hidden="true">✕</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            <div className="line">
              <span>Tạm tính</span>
              <span className="num">{vnd(invoice.subtotal)}</span>
            </div>
            <div className="line">
              <span>{invoice.promotionName ? `Khuyến mãi: ${invoice.promotionName}` : 'Khuyến mãi'}</span>
              <span className="num">{invoice.discountTotal ? `−${vnd(invoice.discountTotal)}` : '—'}</span>
            </div>
            <div className="line total grand">
              <span>Tổng thanh toán</span>
              <span className="num">{vnd(invoice.total)}</span>
            </div>
            {(invoice.tipAmount ?? 0) > 0 && (
              <div className="line small">
                <span>Tiền tip (tách riêng doanh thu)</span>
                <span className="num">{vnd(invoice.tipAmount!)}</span>
              </div>
            )}
            {paidAmount > 0 && (
              <div className="line small">
                <span>Đã thu</span>
                <span className="num">{vnd(paidAmount)}</span>
              </div>
            )}
          </div>

          {editable && (
            <form className="row add-product" onSubmit={addProduct} aria-label="Thêm sản phẩm bán lẻ">
              <label className="field grow">
                <span>Thêm sản phẩm bán lẻ</span>
                <select className="input" value={productId ?? ''} onChange={(e) => dispatch({ type: 'SET', patch: { productId: e.target.value ? Number(e.target.value) : null } })}>
                  <option value="">— Chọn sản phẩm —</option>
                  {(products.data ?? []).filter((p) => p.active).map((p) => (
                    <option key={p.id} value={p.id} disabled={p.stock <= 0}>
                      {p.name} · {vnd(p.price)} · còn {p.stock}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field qty">
                <span>SL</span>
                <input className="input" type="number" min={1} value={qty} onChange={(e) => dispatch({ type: 'SET', patch: { qty: Math.max(1, Number(e.target.value)) } })} />
              </label>
              <button type="submit" className="btn btn-outline" disabled={act.busy}>Thêm</button>
            </form>
          )}

          {editable && (
            <form className="stack" onSubmit={addAdjustment} aria-label="Điều chỉnh hóa đơn">
              <h3 className="step-title">Điều chỉnh</h3>
              <Segmented<'DISCOUNT' | 'SURCHARGE'>
                label="Loại điều chỉnh"
                value={adjKind}
                onChange={(v) => dispatch({ type: 'SET', patch: { adjKind: v } })}
                options={[{ value: 'DISCOUNT', label: 'Giảm giá' }, { value: 'SURCHARGE', label: 'Phụ thu' }]}
              />
              <div className="row add-product">
                <label className="field grow">
                  <span>Mô tả (được ghi nhật ký)</span>
                  <input className="input" value={adjDesc} maxLength={200} onChange={(e) => dispatch({ type: 'SET', patch: { adjDesc: e.target.value } })} placeholder={adjKind === 'DISCOUNT' ? 'VD: Khách chờ lâu, giảm 50k' : 'VD: Tóc dài, phụ thu thuốc'} />
                </label>
                <label className="field">
                  <span>Số tiền (₫)</span>
                  <input className="input" type="number" min={1} step={1000} value={adjAmount} onChange={(e) => dispatch({ type: 'SET', patch: { adjAmount: e.target.value } })} />
                </label>
                <button type="submit" className="btn btn-outline" disabled={act.busy}>{adjKind === 'DISCOUNT' ? 'Giảm giá' : 'Phụ thu'}</button>
              </div>
              {act.error && act.error.includes('yêu cầu duyệt') && (
                <div className="alert warn small">
                  Đã tạo yêu cầu phê duyệt. Quản lý/chủ có thể xử lý tại <Link to="/duyet-giam-gia">Duyệt giảm giá</Link>.
                </div>
              )}
            </form>
          )}

          {invoice.status !== 'CANCELLED' && (
            <form className="stack" onSubmit={saveTip} aria-label="Tiền tip cho thợ">
              <h3 className="step-title">Tiền tip (không tính vào doanh thu)</h3>
              <div className="row add-product">
                <label className="field grow">
                  <span>Thợ nhận tip</span>
                  <select className="input" value={tipRecipientId} onChange={(e) => setTipRecipientId(e.target.value)}>
                    <option value="">— Không chỉ định —</option>
                    {(employees.data ?? []).filter((e) => e.status === 'ACTIVE' && (e.position === 'STYLIST' || e.position === 'ASSISTANT')).map((e) => (
                      <option key={e.id} value={e.id}>{e.fullName}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Tiền tip (₫)</span>
                  <input className="input" type="number" min={0} step={5000} value={tipInput} onChange={(e) => setTipInput(e.target.value)} placeholder="VD: 50000" />
                </label>
                <button type="submit" className="btn btn-outline" disabled={act.busy}>Lưu tip</button>
              </div>
            </form>
          )}

          {editable && (
            <div className="stack" aria-label="Gói trả trước và voucher">
              <h3 className="step-title">Gói trả trước &amp; voucher</h3>
              <form className="row add-product" onSubmit={sellPackage} aria-label="Bán gói dịch vụ">
                <label className="field grow">
                  <span>Bán gói dịch vụ</span>
                  <select className="input" value={packageId ?? ''} disabled={!invoice.customer} onChange={(e) => dispatch({ type: 'SET', patch: { packageId: e.target.value ? Number(e.target.value) : null } })}>
                    <option value="">{invoice.customer ? '— Chọn gói —' : 'Hóa đơn chưa gắn khách hàng'}</option>
                    {(packages.data ?? []).filter((p) => p.active).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · {p.sessions} lần · {vnd(p.price)} · {p.validDays} ngày
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className="btn btn-outline" disabled={act.busy || !invoice.customer}>Bán gói</button>
              </form>
              <form className="row add-product" onSubmit={applyVoucher} aria-label="Áp voucher">
                <label className="field grow">
                  <span>Mã voucher quà tặng</span>
                  <input className="input" value={voucherCode} maxLength={20} onChange={(e) => dispatch({ type: 'SET', patch: { voucherCode: e.target.value } })} placeholder="VD: VC-ABCD2345" />
                </label>
                <button type="submit" className="btn btn-outline" disabled={act.busy}>Áp voucher</button>
              </form>
              {loyaltyCustomerId && loyalty.data && (
                invoice.pointsAdjustmentItemId ? (
                  <div className="alert ok small">
                    Đã đổi <strong>{invoice.pointsRedeemed ?? 0} điểm</strong> trên hóa đơn này (còn <strong>{loyalty.data.points} điểm</strong> · hạng {loyalty.data.tierLabel}). Bỏ dòng đổi điểm ở trên nếu muốn đổi số điểm khác.
                  </div>
                ) : (
                  <form className="row add-product" onSubmit={submitRedeemPoints} aria-label="Đổi điểm thành viên">
                    <label className="field grow">
                      <span>
                        Đổi điểm thành viên ({loyalty.data.points} điểm · hạng {loyalty.data.tierLabel} · 1 điểm = 1.000 ₫)
                      </span>
                      <input
                        className="input"
                        type="number"
                        min={1}
                        max={Math.max(1, Math.min(loyalty.data.points, Math.floor(invoice.total / 1000)))}
                        value={redeemPoints}
                        disabled={loyalty.data.points <= 0 || invoice.total < 1000}
                        onChange={(e) => dispatch({ type: 'SET', patch: { redeemPoints: e.target.value } })}
                        placeholder={loyalty.data.points > 0 ? `Tối đa ${Math.min(loyalty.data.points, Math.floor(invoice.total / 1000))} điểm` : 'Chưa có điểm khả dụng'}
                      />
                    </label>
                    {loyalty.data.points > 0 && Math.floor(invoice.total / 1000) > 0 && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={act.busy}
                        onClick={() => dispatch({ type: 'SET', patch: { redeemPoints: String(Math.min(loyalty.data!.points, Math.floor(invoice.total / 1000))) } })}
                      >
                        Tối đa
                      </button>
                    )}
                    <button
                      type="submit"
                      className="btn btn-outline"
                      disabled={act.busy || loyalty.data.points <= 0 || invoice.total < 1000}
                    >
                      Đổi điểm
                    </button>
                  </form>
                )
              )}
              <p className="muted small" style={{ margin: 0 }}>Khách có gói còn lần dùng cho dịch vụ nào thì hệ thống tự trừ khi lập hóa đơn. Voucher dùng một lần, phần mệnh giá thừa không bảo lưu.</p>
            </div>
          )}

          {invoice.payments.length > 0 && (
            <div className="stack" style={{ gap: 8 }}>
              <h3 className="step-title">Giao dịch</h3>
              {invoice.payments.map((p) => (
                <div key={p.id} className="line">
                  <div className="stack" style={{ gap: 2 }}>
                    <span>{PAYMENT_METHOD_LABEL[p.method]} · {vnd(p.amount)}</span>
                    <span className="muted small">{p.reference} · {time(p.createdAt)}</span>
                  </div>
                  <StatusBadge map={PAYMENT_STATUS} value={p.status} />
                </div>
              ))}
            </div>
          )}
          {invoice.cancelReason && <div className="alert bad">Lý do hủy: {invoice.cancelReason}</div>}
        </section>

        <aside className="card stack pay-panel" aria-label="Thanh toán">
          <h2 className="section-title">Thanh toán</h2>
          {invoice.status === 'PAID' && <div className="alert ok">Hóa đơn đã thanh toán đủ {vnd(invoice.total)}.</div>}
          {invoice.status === 'CANCELLED' && <div className="alert bad">Hóa đơn đã hủy.</div>}
          {reissuable && (
            <div className="subpanel stack" style={{ gap: 8 }}>
              <span className="small">Phiên {invoice.session!.code} đang chờ thanh toán: lập hóa đơn mới, hoặc mở lại phiên để sửa dịch vụ trước.</span>
              <div className="row">
                <button type="button" className="btn btn-gold btn-sm" disabled={act.busy} onClick={newInvoice}>Lập hóa đơn mới</button>
                <button type="button" className="btn btn-outline btn-sm" disabled={act.busy} onClick={reopenSession}>Mở lại phiên</button>
              </div>
            </div>
          )}

          {pending.map((p) => (
            <div key={p.id} className="subpanel stack" style={{ gap: 8 }}>
              <div className="spread">
                <strong className="small">Chuyển khoản {vnd(p.amount)}</strong>
                <span className="badge warn">Chờ xác nhận</span>
              </div>
              <span className="muted small">Mã GD: {p.reference}</span>
              <div className="row">
                <button type="button" className="btn btn-gold btn-sm" disabled={act.busy} onClick={() => resolve(p, true)}>Xác nhận</button>
                <button type="button" className="btn btn-danger btn-sm" disabled={act.busy} onClick={() => resolve(p, false)}>Thất bại</button>
              </div>
            </div>
          ))}

          {editable && remaining > 0 && (
            <form className="stack" onSubmit={pay}>
              <Segmented<'CASH' | 'TRANSFER'>
                label="Phương thức thanh toán"
                value={method}
                onChange={(v) => dispatch({ type: 'SET', patch: { method: v } })}
                options={[{ value: 'CASH', label: 'Tiền mặt' }, { value: 'TRANSFER', label: 'Chuyển khoản' }]}
              />
              <label className="field">
                <span>Số tiền (₫)</span>
                <input className="input" type="number" min={1} value={amount} onChange={(e) => dispatch({ type: 'SET', patch: { amount: e.target.value } })} />
              </label>
              {method === 'TRANSFER' && (
                <>
                  <label className="field">
                    <span>Mã giao dịch / nội dung chuyển khoản</span>
                    <input className="input" value={reference} onChange={(e) => dispatch({ type: 'SET', patch: { reference: e.target.value } })} placeholder="VD: FT2610221234" />
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={seen} onChange={(e) => dispatch({ type: 'SET', patch: { seen: e.target.checked } })} />
                    <span>Đã thấy tiền về tài khoản salon</span>
                  </label>
                  <p className="muted small" style={{ margin: 0 }}>
                    Chỉ xác nhận khi đã thấy tiền về. Giao dịch trùng mã sẽ không cộng doanh thu lần hai.
                  </p>
                </>
              )}
              <button type="submit" className="btn btn-gold" disabled={act.busy}>
                {method === 'CASH' ? 'Xác nhận đã nhận tiền' : seen ? 'Ghi nhận chuyển khoản' : 'Ghi nhận, chờ tiền về'}
              </button>
            </form>
          )}
          {cancellable && (
            <button type="button" className="btn btn-danger btn-sm" onClick={() => dispatch({ type: 'SET', patch: { cancelOpen: true } })}>
              Hủy hóa đơn
            </button>
          )}
          {invoice.status === 'PAID' && !isOwner && <p className="muted small" style={{ margin: 0 }}>Hóa đơn đã thanh toán chỉ chủ salon được hủy.</p>}
        </aside>
      </div>

      {cancelOpen && <CancelInvoice invoice={invoice} onClose={() => dispatch({ type: 'SET', patch: { cancelOpen: false } })} onDone={(r) => { inv.setData(r); dispatch({ type: 'SET', patch: { cancelOpen: false } }); }} />}
    </div>
  );
}

/**
 * Hủy hóa đơn. Đã thu tiền (tiền mặt / chuyển khoản) thì phải xác nhận "Đã hoàn tiền cho khách"
 * và gửi `refund: true`; API ghi một giao dịch hoàn tiền âm. Lỗi API (vd không đủ quyền) hiện ngay trong hộp.
 */
function CancelInvoice({ invoice, onClose, onDone }: { invoice: Invoice; onClose: () => void; onDone: (i: Invoice) => void }) {
  const [reason, setReason] = useState('');
  const [refunded, setRefunded] = useState(false);
  const act = useAction();
  const refund = refundableAmount(invoice.payments);
  const needsRefund = refund > 0;
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!reason.trim()) return act.setError('Cần ghi lý do hủy');
    if (needsRefund && !refunded) return act.setError(`Hóa đơn đã thu ${vnd(refund)}. Hoàn tiền cho khách rồi đánh dấu "Đã hoàn tiền cho khách".`);
    const body = needsRefund ? { reason: reason.trim(), refund: true } : { reason: reason.trim() };
    const r = await act.run(() => api<Invoice>(`/invoices/${invoice.id}/cancel`, { body }));
    if (r) onDone(r);
  }
  return (
    <Modal
      title={`Hủy hóa đơn ${invoice.code}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Giữ hóa đơn</button>
          <button type="submit" form="cancel-inv" className="btn btn-danger" disabled={act.busy || (needsRefund && !refunded)}>
            {needsRefund ? `Hủy và hoàn ${vnd(refund)}` : 'Hủy hóa đơn'}
          </button>
        </>
      }
    >
      <form id="cancel-inv" className="stack" onSubmit={submit}>
        {invoice.status === 'PAID' && (
          <div className="alert warn">
            Hóa đơn đã thanh toán: hoa hồng, kho và lượt ghé sẽ được đảo lại. Phiên phục vụ về trạng thái chờ thanh toán để lập hóa đơn mới.
          </div>
        )}
        {needsRefund && (
          <div className="subpanel stack" style={{ gap: 8 }}>
            <span>
              Khách đã trả <strong>{vnd(refund)}</strong>. Hãy hoàn lại số tiền này cho khách trước khi hủy; hệ thống sẽ ghi một giao dịch hoàn tiền.
            </span>
            <label className="check">
              <input type="checkbox" checked={refunded} onChange={(e) => setRefunded(e.target.checked)} />
              <span>Đã hoàn tiền cho khách</span>
            </label>
          </div>
        )}
        <label className="field">
          <span>Lý do hủy (bắt buộc, được ghi nhật ký)</span>
          <textarea className="input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <ErrorAlert error={act.error} />
      </form>
    </Modal>
  );
}
