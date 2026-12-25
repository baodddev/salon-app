import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { INVOICE_STATUS, time, todayVN, vnd } from '@salon/shared/format';
import { customerName, useLoad } from '../../lib/util';
import type { Invoice } from '../../lib/types';
import { Empty, ErrorAlert, Kpi, Loading, PageHead, Segmented, StatusBadge } from '../../components/ui';
import { DatePicker } from '../../components/DatePicker';

type Filter = '' | 'DRAFT' | 'PENDING' | 'PAID' | 'CANCELLED';

export function InvoicesPage() {
  const [day, setDay] = useState(todayVN());
  const [status, setStatus] = useState<Filter>('');
  const [query, setQuery] = useState('');
  const inv = useLoad(() => api<Invoice[]>('/invoices', { query: { date: day, status: status || undefined } }), [day, status]);
  const list = inv.data ?? [];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((i) => {
      const name = customerName(i.customer, i.session?.walkInName).toLowerCase();
      return i.code.toLowerCase().includes(q) || name.includes(q);
    });
  }, [list, query]);

  const paid = list.filter((i) => i.status === 'PAID').reduce((t, i) => t + i.total, 0);
  const pending = list.filter((i) => i.status === 'PENDING' || i.status === 'DRAFT').reduce((t, i) => t + i.total, 0);

  return (
    <div className="page stack">
      <PageHead
        title="Hóa đơn"
        sub="Hóa đơn được lập từ phiên phục vụ đã hoàn tất tại mục Đang phục vụ."
      />

      {inv.data && (
        <div className="kpi-grid" aria-label="Tổng hợp hóa đơn trong ngày">
          <Kpi label="Hóa đơn trong ngày" value={list.length} />
          <Kpi label="Đã thu" value={vnd(paid)} tone="gold" />
          <Kpi label="Chờ thu" value={vnd(pending)} />
        </div>
      )}

      <div className="filter-bar">
        <Segmented<Filter>
          label="Lọc theo trạng thái"
          value={status}
          onChange={setStatus}
          options={[
            { value: '', label: 'Tất cả' },
            ...(['DRAFT', 'PENDING', 'PAID', 'CANCELLED'] as const).map((s) => ({ value: s, label: INVOICE_STATUS[s].label })),
          ]}
        />
        <div className="filter-controls">
          <label aria-label="Tìm mã hóa đơn hoặc tên khách">
            <input
              className="input search-input"
              type="search"
              placeholder="Tìm mã, tên khách…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label aria-label="Ngày lập">
            <DatePicker className="date-input" allowClear placeholder="Mọi ngày" ariaLabel="Ngày lập" value={day} onChange={setDay} />
          </label>
        </div>
      </div>

      <ErrorAlert error={inv.error} />
      {inv.loading && !inv.data && <Loading />}
      {inv.data && filtered.length === 0 && (
        <Empty>{query.trim() ? 'Không tìm thấy hóa đơn khớp từ khóa.' : 'Không có hóa đơn nào trong ngày với bộ lọc này.'}</Empty>
      )}

      {filtered.length > 0 && (
        <>
          <div className="card flush table-wrap hide-mobile">
            <table className="table">
              <thead>
                <tr>
                  <th>Mã hóa đơn</th>
                  <th>Khách hàng</th>
                  <th>Giờ lập</th>
                  <th>Khuyến mãi</th>
                  <th className="num">Tổng</th>
                  <th>Trạng thái</th>
                  <th><span className="sr-only">Mở</span></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((i) => (
                  <tr key={i.id}>
                    <td className="tabular"><Link to={`/hoa-don/${i.id}`}>{i.code}</Link></td>
                    <td>{customerName(i.customer, i.session?.walkInName)}</td>
                    <td className="tabular muted">{time(i.createdAt)}</td>
                    <td className="muted small">{i.promotionName ?? '—'}</td>
                    <td className="num">{vnd(i.total)}</td>
                    <td><StatusBadge map={INVOICE_STATUS} value={i.status} /></td>
                    <td style={{ textAlign: 'right' }}>
                      <Link className="btn btn-outline btn-sm" to={`/hoa-don/${i.id}`}>Mở</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mobile-card-list show-mobile">
            {filtered.map((i) => (
              <Link key={i.id} className="mobile-record" to={`/hoa-don/${i.id}`}>
                <div className="mobile-record-row">
                  <span className="mobile-record-title ellipsis">{customerName(i.customer, i.session?.walkInName)}</span>
                  <StatusBadge map={INVOICE_STATUS} value={i.status} />
                </div>
                <div className="mobile-record-row">
                  <span className="muted small tabular">{i.code} · {time(i.createdAt)}</span>
                  <span className="mobile-record-amount">{vnd(i.total)}</span>
                </div>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
