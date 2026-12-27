import { FormEvent, useState } from 'react';
import { api } from '@salon/shared/api';
import { useAuth } from '@salon/shared/auth';
import { dateTime, vnd } from '@salon/shared/format';
import { TX_TYPE } from '../../lib/labels';
import { useAction, useLoad } from '../../lib/util';
import type { InventoryTx, Product } from '../../lib/types';
import { Modal } from '../../components/Overlay';
import { ErrorAlert, Field, Loading, OkAlert, PageHead, Section } from '../../components/ui';

interface Line {
  productId: number | '';
  quantity: number;
  unitCost: number;
}

interface TransferLine {
  productId: number | '';
  quantity: number;
}

type Supplier = { id: number; name: string; active: boolean };
type StockBranch = { id: number; name: string; status: string };
type Suggestion = { productId: number; consumed30d: number; suggestedQty: number };
type TransferGroup = {
  reference: string;
  createdAt: string;
  lines: (InventoryTx & { product: Product & { branch?: StockBranch | null } })[];
};

function SupplierEditor({ suppliers, onDone }: { suppliers: Supplier[]; onDone: () => Promise<unknown> }) {
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [name, setName] = useState('');
  const act = useAction();

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || act.busy) return;
    const result = await act.run(() => api<Supplier>(editing ? `/inventory/suppliers/${editing.id}` : '/inventory/suppliers', {
      method: editing ? 'PATCH' : 'POST', body: { name: name.trim() },
    }), 'Đã lưu nhà cung cấp');
    if (result) { setName(''); setEditing(null); await onDone(); }
  }

  async function toggle(supplier: Supplier) {
    const result = await act.run(() => api<Supplier>(`/inventory/suppliers/${supplier.id}`, {
      method: 'PATCH', body: { active: !supplier.active },
    }), 'Đã cập nhật trạng thái nhà cung cấp');
    if (result) await onDone();
  }

  return <Section title="Danh mục nhà cung cấp">
    <div className="stack">
      {suppliers.map((supplier) => <div className="row" key={supplier.id}>
        <span>{supplier.name}{!supplier.active && ' · Ngừng dùng'}</span>
        <button type="button" className="btn btn-outline btn-sm" disabled={act.busy} onClick={() => { setEditing(supplier); setName(supplier.name); act.reset(); }}>Sửa</button>
        <button type="button" className="btn btn-outline btn-sm" disabled={act.busy} onClick={() => void toggle(supplier)}>{supplier.active ? 'Ngừng dùng' : 'Kích hoạt'}</button>
      </div>)}
      <form className="stack" onSubmit={save}>
        <Field label={editing ? 'Đổi tên nhà cung cấp' : 'Tên nhà cung cấp mới'}><input className="input" required maxLength={160} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="row">
          <button className="btn btn-outline" disabled={act.busy}>{editing ? 'Lưu tên' : 'Thêm nhà cung cấp'}</button>
          {editing && <button type="button" className="btn btn-ghost" onClick={() => { setEditing(null); setName(''); }}>Hủy</button>}
        </div>
      </form>
      <ErrorAlert error={act.error} /><OkAlert message={act.message} />
    </div>
  </Section>;
}

export function InventoryPage() {
  const { user } = useAuth();
  return <InventoryScope key={user?.accountId} owner={user?.role === 'OWNER'} />;
}

function InventoryScope({ owner }: { owner: boolean }) {
  const scope = useLoad(async () => {
    const [profile, activeBranches, ownerBranches] = await Promise.all([
      api<{ branch?: StockBranch }>('/employees/me'),
      api<StockBranch[]>('/branches'),
      owner ? api<StockBranch[]>('/branches/all') : Promise.resolve([] as StockBranch[]),
    ]);
    const branches = owner ? ownerBranches : profile.branch ? [profile.branch] : [];
    return { branches, activeBranches, defaultId: profile.branch?.id };
  });
  const [id, setId] = useState<number>();
  const branches = scope.data?.branches ?? [];
  const activeBranches = scope.data?.activeBranches ?? [];
  const branch = branches.find((item) => item.id === (id ?? scope.data?.defaultId))
    ?? branches.find((item) => item.status === 'ACTIVE') ?? branches[0];
  const targetBranches = branch ? activeBranches.filter((item) => item.id !== branch.id && item.status === 'ACTIVE') : [];
  return <div className="page stack">
    <PageHead title="Kho" sub={branch?.name} />
    <ErrorAlert error={scope.error ?? (!scope.loading && !branch ? 'Chưa xác định được chi nhánh kho' : null)} />
    {scope.error && <button className="btn btn-outline" onClick={scope.reload}>Tải lại</button>}
    {scope.loading && <Loading />}
    {owner && branch && <Field label="Chi nhánh kho"><select className="input" value={branch.id} onChange={(e) => setId(Number(e.target.value))}>
      {branches.map((item) => <option key={item.id} value={item.id}>{item.name}{item.status !== 'ACTIVE' ? ' (Ngừng hoạt động)' : ''}</option>)}
    </select></Field>}
    {branch && <BranchInventory key={branch.id} branch={branch} targetBranches={targetBranches} owner={owner} />}
  </div>;
}

function BranchInventory({ branch, targetBranches, owner }: { branch: StockBranch; targetBranches: StockBranch[]; owner: boolean }) {
  const branchId = branch.id;
  const query = { branchId };
  const products = useLoad(() => api<Product[]>('/inventory/products', { query }));
  const txs = useLoad(() => api<(InventoryTx & { supplier?: Supplier | null })[]>('/inventory/transactions', { query }));
  const transfers = useLoad(() => api<TransferGroup[]>('/inventory/transfers', { query }));
  const suggestions = useLoad(() => api<{ items: Suggestion[] }>('/inventory/replenishment', { query }));
  const suppliers = useLoad(() => api<Supplier[]>('/inventory/suppliers', { query: { includeInactive: owner } }));
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferMessage, setTransferMessage] = useState<string | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | 'new' | null>(null);
  const byProduct = new Map(suggestions.data?.items.map((item) => [item.productId, item]));
  const list = products.data ?? [];
  const low = list.filter((p) => p.active && p.stock <= p.minStock);
  const refresh = () => {
    products.reload();
    txs.reload();
    transfers.reload();
    suggestions.reload();
  };

  return (
    <div className="stack">
      <div className="spread">
        <p style={{ margin: 0 }}>{list.length} mặt hàng · {low.length} sắp hết</p>
        <div className="btn-row">
          {branch.status === 'ACTIVE' && targetBranches.length > 0 && list.length > 0 && (
            <button type="button" className="btn btn-outline btn-sm" onClick={() => { setTransferMessage(null); setTransferOpen(true); }}>
              ⇄ Chuyển kho chi nhánh
            </button>
          )}
          {owner && <button type="button" className="btn btn-gold btn-sm" onClick={() => setEditingProduct('new')}>+ Thêm sản phẩm</button>}
        </div>
      </div>
      <OkAlert message={transferMessage} />
      <ErrorAlert error={products.error} />
      <ErrorAlert error={suggestions.error} />
      {suggestions.error && <button className="btn btn-outline" onClick={suggestions.reload}>Tải lại gợi ý nhập</button>}
      {products.loading && !products.data && <Loading />}
      {list.length > 0 && (
        <div className="card flush table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>SKU</th><th>Tên</th><th>Loại</th><th className="num">Giá bán</th><th className="num">Giá vốn BQ</th><th className="num">Tồn</th><th className="num">Tối thiểu</th><th>Tình trạng</th><th>Tiêu thụ 30 ngày</th><th>Gợi ý nhập</th>{owner && <th><span className="sr-only">Sửa</span></th>}
              </tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id}>
                  <td className="small">{p.sku}</td>
                  <td>{p.name}</td>
                  <td className="small">{p.kind === 'RETAIL' ? 'Bán lẻ' : 'Nguyên liệu'}</td>
                  <td className="num">{p.kind === 'RETAIL' ? vnd(p.price) : '—'}</td>
                  <td className="num muted small">{p.avgUnitCost ? vnd(p.avgUnitCost) : '—'}</td>
                  <td className="num">{p.stock} {p.unit}</td>
                  <td className="num">{p.minStock}</td>
                  <td>{!p.active ? <span className="badge neutral">Ngừng dùng</span> : p.stock <= p.minStock ? <span className="badge warn">Sắp hết</span> : <span className="badge ok">Đủ hàng</span>}</td>
                  <td>{byProduct.has(p.id) ? `${byProduct.get(p.id)!.consumed30d} ${p.unit}` : '—'}</td>
                  <td>{byProduct.has(p.id) ? `${byProduct.get(p.id)!.suggestedQty} ${p.unit}` : '—'}</td>
                  {owner && <td><button type="button" className="btn btn-outline btn-sm" onClick={() => setEditingProduct(p)}>Sửa</button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ErrorAlert error={suppliers.error} />
      {suppliers.error && <button className="btn btn-outline" onClick={suppliers.reload}>Tải lại nhà cung cấp</button>}
      {owner && <SupplierEditor suppliers={suppliers.data ?? []} onDone={suppliers.reload} />}
      {branch.status === 'ACTIVE' && <div className="two-col even">
        <ReceiptForm products={list} branchId={branchId} suppliers={(suppliers.data ?? []).filter((item) => item.active)} onDone={refresh} />
        <MovementForm products={list} branchId={branchId} onDone={refresh} />
      </div>}
      <Section title="Biến động kho gần đây">
        <ErrorAlert error={txs.error} />
        {txs.error && <button className="btn btn-outline" onClick={txs.reload}>Tải lại biến động</button>}
        {txs.loading && !txs.data ? (
          <Loading />
        ) : (txs.data ?? []).length === 0 ? (
          <p className="muted small">Chưa có biến động kho.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Thời gian</th><th>Sản phẩm</th><th>Loại</th><th className="num">SL</th><th className="num">Tồn sau</th><th>Ghi chú</th></tr>
              </thead>
              <tbody>
                {(txs.data ?? []).slice(0, 30).map((t) => (
                  <tr key={t.id}>
                    <td className="small">{dateTime(t.createdAt)}</td>
                    <td>{t.product.name}</td>
                    <td className="small">{TX_TYPE[t.type] ?? t.type}</td>
                    <td className="num">{t.quantity > 0 ? `+${t.quantity}` : t.quantity}</td>
                    <td className="num">{t.stockAfter}</td>
                    <td className="small muted">{[t.reference, t.supplier?.name, t.note].filter(Boolean).join(' · ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      <Section title="Lịch sử chuyển kho">
        <ErrorAlert error={transfers.error} />
        {transfers.loading && !transfers.data ? (
          <Loading />
        ) : (transfers.data ?? []).length === 0 ? (
          <p className="muted small">Chưa có phiếu chuyển kho nào.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Mã phiếu</th><th>Thời gian</th><th>Sản phẩm</th><th>Chi nhánh</th><th className="num">SL</th><th>Ghi chú</th></tr>
              </thead>
              <tbody>
                {(transfers.data ?? []).slice(0, 30).flatMap((group) =>
                  (group.lines ?? []).map((line) => (
                    <tr key={`${group.reference}-${line.id}`}>
                      <td className="small">{group.reference}</td>
                      <td className="small">{dateTime(line.createdAt ?? group.createdAt)}</td>
                      <td>{line.product?.name ?? '—'}</td>
                      <td className="small">{line.product?.branch?.name ?? '—'}</td>
                      <td className="num">{line.quantity > 0 ? `+${line.quantity}` : line.quantity}</td>
                      <td className="small muted">{line.note ?? '—'}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      {transferOpen && (
        <TransferModal
          fromBranch={branch}
          targetBranches={targetBranches}
          products={list.filter((p) => p.active)}
          onClose={() => setTransferOpen(false)}
          onDone={(ref, toName) => {
            setTransferOpen(false);
            setTransferMessage(`Đã tạo phiếu chuyển kho ${ref} sang ${toName}.`);
            refresh();
          }}
        />
      )}
      {editingProduct && (
        <ProductModal
          product={editingProduct === 'new' ? null : editingProduct}
          branchId={branchId}
          onClose={() => setEditingProduct(null)}
          onDone={() => { setEditingProduct(null); refresh(); }}
        />
      )}
    </div>
  );
}

function ProductModal({ product, branchId, onClose, onDone }: { product: Product | null; branchId: number; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({
    sku: product?.sku ?? '',
    name: product?.name ?? '',
    kind: product?.kind ?? 'RETAIL',
    unit: product?.unit ?? 'chai',
    price: product?.price ?? 0,
    minStock: product?.minStock ?? 5,
    active: product?.active ?? true,
  });
  const act = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.name.trim() || (!product && !f.sku.trim())) return act.setError('Nhập đầy đủ SKU và tên sản phẩm.');
    const r = await act.run(() => (product
      ? api(`/inventory/products/${product.id}`, { method: 'PATCH', body: { name: f.name.trim(), unit: f.unit.trim(), price: f.price, minStock: f.minStock, active: f.active } })
      : api('/inventory/products', { body: { sku: f.sku.trim(), name: f.name.trim(), kind: f.kind, unit: f.unit.trim(), price: f.price, minStock: f.minStock, active: f.active, branchId } })));
    if (r) onDone();
  }

  return (
    <Modal title={product ? `Sửa "${product.name}"` : 'Thêm sản phẩm'} onClose={onClose} footer={<><button type="button" className="btn btn-outline" onClick={onClose}>Hủy bỏ</button><button type="submit" form="product-form" className="btn btn-gold" disabled={act.busy}>Lưu</button></>}>
      <form id="product-form" className="stack" onSubmit={submit}>
        <div className="form-grid">
          <Field label="SKU"><input className="input" required disabled={!!product} maxLength={30} value={f.sku} onChange={(e) => setF({ ...f, sku: e.target.value })} /></Field>
          <Field label="Tên sản phẩm"><input className="input" required maxLength={160} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Loại">
            <select className="input" disabled={!!product} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as Product['kind'] })}>
              <option value="RETAIL">Bán lẻ</option>
              <option value="MATERIAL">Nguyên liệu</option>
            </select>
          </Field>
          <Field label="Đơn vị"><input className="input" required maxLength={20} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} /></Field>
          <Field label="Giá bán (₫)"><input className="input" type="number" min={0} step={1000} value={f.price} onChange={(e) => setF({ ...f, price: Number(e.target.value) })} /></Field>
          <Field label="Tồn tối thiểu"><input className="input" type="number" min={0} value={f.minStock} onChange={(e) => setF({ ...f, minStock: Number(e.target.value) })} /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /><span>Đang sử dụng</span></label>
        <ErrorAlert error={act.error} />
      </form>
    </Modal>
  );
}

function ReceiptForm({ products, branchId, suppliers, onDone }: { products: Product[]; branchId: number; suppliers: Supplier[]; onDone: () => void }) {
  const [lines, setLines] = useState<Line[]>([{ productId: '', quantity: 1, unitCost: 0 }]);
  const [note, setNote] = useState('');
  const [supplierId, setSupplierId] = useState<number>();
  const act = useAction();
  const set = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  async function submit(e: FormEvent) {
    e.preventDefault();
    const valid = lines.filter((l) => l.productId && l.quantity > 0);
    if (!valid.length) return act.setError('Thêm ít nhất một dòng hợp lệ');
    const r = await act.run(() => api<{ reference: string }>('/inventory/receipts', { body: {
      branchId, supplierId, lines: valid, note: note.trim() || undefined,
    } }), (saved) => `Đã lưu phiếu ${saved.reference}`);
    if (r) {
      setLines([{ productId: '', quantity: 1, unitCost: 0 }]);
      setNote('');
      setSupplierId(undefined);
      onDone();
    }
  }
  return (
    <Section title="Phiếu nhập kho">
      <form className="stack" onSubmit={submit}>
        <Field label="Nhà cung cấp"><select className="input" value={supplierId ?? ''} onChange={(e) => setSupplierId(Number(e.target.value) || undefined)}>
          <option value="">Chưa chọn</option>
          {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
        </select></Field>
        {lines.map((l, i) => (
          <div key={i} className="receipt-line">
            <Field label={`Sản phẩm dòng ${i + 1}`}>
              <select className="input" value={l.productId} onChange={(e) => set(i, { productId: e.target.value ? Number(e.target.value) : '' })}>
                <option value="">— Chọn —</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Số lượng"><input className="input" type="number" min={1} value={l.quantity} onChange={(e) => set(i, { quantity: Number(e.target.value) })} /></Field>
            <Field label="Đơn giá nhập (₫)"><input className="input" type="number" min={0} step={1000} value={l.unitCost} onChange={(e) => set(i, { unitCost: Number(e.target.value) })} /></Field>
            {lines.length > 1 && (
              <button type="button" className="btn btn-ghost btn-sm icon-btn" aria-label={`Xóa dòng ${i + 1}`} onClick={() => setLines(lines.filter((_, j) => j !== i))}>
                <span aria-hidden="true">✕</span>
              </button>
            )}
          </div>
        ))}
        <div><button type="button" className="btn btn-ghost btn-sm" onClick={() => setLines([...lines, { productId: '', quantity: 1, unitCost: 0 }])}>+ Thêm dòng</button></div>
        <Field label="Ghi chú"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: Nhập từ nhà cung cấp A" /></Field>
        <ErrorAlert error={act.error} />
        <OkAlert message={act.message} />
        <div><button type="submit" className="btn btn-gold btn-sm" disabled={act.busy}>Lưu phiếu nhập</button></div>
      </form>
    </Section>
  );
}

function MovementForm({ products, branchId, onDone }: { products: Product[]; branchId: number; onDone: () => void }) {
  const [productId, setProductId] = useState<number | ''>('');
  const [type, setType] = useState<'USAGE' | 'DAMAGE' | 'ADJUSTMENT'>('USAGE');
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState('');
  const act = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!productId) return act.setError('Chọn sản phẩm');
    if (!quantity) return act.setError('Số lượng phải khác 0');
    if (!note.trim()) return act.setError('Cần ghi chú lý do');
    const q = type === 'ADJUSTMENT' ? quantity : -Math.abs(quantity);
    const r = await act.run(() => api('/inventory/movements', { body: { productId, branchId, type, quantity: q, note: note.trim() } }), 'Đã ghi nhận biến động kho');
    if (r) {
      setNote('');
      setQuantity(1);
      onDone();
    }
  }
  return (
    <Section title="Xuất dùng / hư hỏng / điều chỉnh">
      <form className="stack" onSubmit={submit}>
        <Field label="Sản phẩm">
          <select className="input" value={productId} onChange={(e) => setProductId(e.target.value ? Number(e.target.value) : '')}>
            <option value="">— Chọn —</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <div className="form-grid">
          <Field label="Loại">
            <select className="input" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
              <option value="USAGE">Dùng cho dịch vụ (trừ kho)</option>
              <option value="DAMAGE">Hư hỏng (trừ kho)</option>
              <option value="ADJUSTMENT">Điều chỉnh kiểm kê (+/−)</option>
            </select>
          </Field>
          <Field label="Số lượng" hint={type === 'ADJUSTMENT' ? 'Số âm để giảm, số dương để tăng' : 'Sẽ trừ khỏi tồn kho'}>
            <input className="input" type="number" value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} />
          </Field>
        </div>
        <Field label="Ghi chú (bắt buộc)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <ErrorAlert error={act.error} />
        <OkAlert message={act.message} />
        <div><button type="submit" className="btn btn-gold btn-sm" disabled={act.busy}>Ghi nhận</button></div>
      </form>
    </Section>
  );
}

function TransferModal({
  fromBranch,
  targetBranches,
  products,
  onClose,
  onDone,
}: {
  fromBranch: StockBranch;
  targetBranches: StockBranch[];
  products: Product[];
  onClose: () => void;
  onDone: (reference: string, toBranchName: string) => void;
}) {
  const [toBranchId, setToBranchId] = useState<number>(targetBranches[0]?.id ?? 0);
  const [lines, setLines] = useState<TransferLine[]>([{ productId: '', quantity: 1 }]);
  const [note, setNote] = useState('');
  const act = useAction();
  const set = (i: number, patch: Partial<TransferLine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!toBranchId) return act.setError('Chọn chi nhánh nhận hàng');
    const valid = lines.filter((l) => l.productId && Number.isInteger(l.quantity) && l.quantity > 0);
    if (!valid.length) return act.setError('Thêm ít nhất một mặt hàng với số lượng nguyên dương');
    const r = await act.run(() => api<{ reference: string; to: { name: string } }>('/inventory/transfers', {
      body: {
        fromBranchId: fromBranch.id,
        toBranchId,
        lines: valid.map((l) => ({ productId: Number(l.productId), quantity: l.quantity })),
        note: note.trim() || undefined,
      },
    }));
    if (r) {
      const targetName = r.to?.name ?? targetBranches.find((b) => b.id === toBranchId)?.name ?? 'chi nhánh nhận';
      onDone(r.reference, targetName);
    }
  }

  return (
    <Modal
      title={`Chuyển kho từ ${fromBranch.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Đóng</button>
          <button type="submit" form="transfer-form" className="btn btn-gold" disabled={act.busy}>Xác nhận chuyển kho</button>
        </>
      }
    >
      <form id="transfer-form" className="stack" onSubmit={submit}>
        <Field label="Chi nhánh nhận">
          <select className="input" value={toBranchId} onChange={(e) => setToBranchId(Number(e.target.value))}>
            {targetBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Field>
        {lines.map((l, i) => (
          <div key={i} className="transfer-line">
            <Field label={`Sản phẩm dòng ${i + 1}`}>
              <select className="input" value={l.productId} onChange={(e) => set(i, { productId: e.target.value ? Number(e.target.value) : '' })}>
                <option value="">— Chọn —</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id} disabled={p.stock <= 0}>
                    {p.name} (còn {p.stock} {p.unit})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Số lượng">
              <input className="input" type="number" min={1} value={l.quantity} onChange={(e) => set(i, { quantity: Number(e.target.value) })} />
            </Field>
            {lines.length > 1 && (
              <button type="button" className="btn btn-ghost btn-sm icon-btn" aria-label={`Xóa dòng ${i + 1}`} onClick={() => setLines(lines.filter((_, j) => j !== i))}>
                <span aria-hidden="true">✕</span>
              </button>
            )}
          </div>
        ))}
        <div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLines([...lines, { productId: '', quantity: 1 }])}>+ Thêm dòng</button>
        </div>
        <Field label="Ghi chú">
          <input className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: Bổ sung vật tư cuối tuần" />
        </Field>
        <ErrorAlert error={act.error} />
      </form>
    </Modal>
  );
}
