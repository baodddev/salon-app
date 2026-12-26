import { api } from '@salon/shared/api';
import { useAction, useLoad } from '../../lib/util';
import { Empty, ErrorAlert, Loading, OkAlert, PageHead } from '../../components/ui';

interface ReviewRow {
  id: number;
  stylist: string;
  invoice: string;
  rating: number;
  comment: string;
  hidden: boolean;
}

export function ReviewsPage() {
  const list = useLoad(() => api<ReviewRow[]>('/reviews/manage'));
  const act = useAction();
  const rows = list.data ?? [];

  async function setHidden(id: number, hidden: boolean) {
    const endpoint = hidden ? 'hide' : 'unhide';
    const message = hidden ? 'Đã ẩn đánh giá.' : 'Đã hiển thị lại đánh giá.';
    const ok = await act.run(() => api(`/reviews/${id}/${endpoint}`, { method: 'PATCH' }), message);
    if (ok !== undefined) await list.reload();
  }

  return (
    <div className="page stack">
      <PageHead
        eyebrow="Khách hàng"
        title="Đánh giá khách hàng"
        sub="Theo dõi nhận xét gắn hóa đơn đã thanh toán và ẩn bình luận không phù hợp."
      />
      <ErrorAlert error={act.error ?? list.error} />
      <OkAlert message={act.message} />
      {list.loading && !list.data && <Loading />}
      {list.data && rows.length === 0 && <Empty>Chưa có đánh giá nào.</Empty>}
      {rows.length > 0 && (
        <div className="card flush table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Hóa đơn</th>
                <th>Thợ</th>
                <th>Điểm</th>
                <th>Bình luận</th>
                <th>Trạng thái</th>
                <th>
                  <span className="sr-only">Thao tác</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="small">{r.invoice}</td>
                  <td>{r.stylist}</td>
                  <td>{r.rating} ★</td>
                  <td>{r.comment || '—'}</td>
                  <td>
                    <span className={`badge ${r.hidden ? 'neutral' : 'ok'}`}>
                      {r.hidden ? 'Đã ẩn' : 'Hiển thị'}
                    </span>
                  </td>
                  <td>
                    {r.hidden ? (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={act.busy}
                        onClick={() => void setHidden(r.id, false)}
                      >
                        Hiển thị lại
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={act.busy}
                        onClick={() => void setHidden(r.id, true)}
                      >
                        Ẩn
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
