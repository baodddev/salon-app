import { useCallback, useEffect, useState } from 'react';
import { api } from '@salon/shared/api';
type Review = { id: number; stylist: string; invoice: string; rating: number; comment: string; hidden: boolean };
export function ReviewsPage() {
  const [rows, setRows] = useState<Review[]>([]); const [error, setError] = useState(''); const [busy, setBusy] = useState<number | null>(null);
  const load = useCallback(() => api<Review[]>('/reviews/manage').then(setRows).catch(e => setError(e.message)), []);
  useEffect(() => { void load(); }, [load]);
  async function hide(id: number) { setBusy(id); setError(''); try { await api(`/reviews/${id}/hide`, { method: 'PATCH' }); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Không thể ẩn đánh giá'); } finally { setBusy(null); } }
  return <div className="page stack"><h1>Đánh giá khách hàng</h1>{error && <div role="alert" className="alert bad">{error}</div>}<div className="card table-wrap"><table className="table"><thead><tr><th>Hóa đơn</th><th>Thợ</th><th>Điểm</th><th>Bình luận</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>{rows.map(r => <tr key={r.id}><td>{r.invoice}</td><td>{r.stylist}</td><td>{r.rating} ★</td><td>{r.comment}</td><td>{r.hidden ? 'Đã ẩn' : 'Hiển thị'}</td><td>{!r.hidden && <button className="btn btn-outline" disabled={busy !== null} onClick={() => void hide(r.id)}>Ẩn</button>}</td></tr>)}</tbody></table>{!rows.length && <p>Chưa có đánh giá.</p>}</div></div>;
}
