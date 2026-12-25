import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { APPOINTMENT_STATUS, COMPLAINT_STATUS, dateTime, shortDay, todayVN, vnd } from '@salon/shared/format';
import { ANOMALY_SEVERITY_LABEL, EQUIPMENT_STATUS, POSITION_LABEL, STOCK_RISK_LABEL } from '../../lib/labels';
import { addDays, useLoad } from '../../lib/util';
import { exportDashboardExcel } from './dashboard-export';
import { useStaffBranch } from '../../layout/StaffLayout';
import type { BranchComparison, CustomerAnalysis, StaffAnomalyAlert, StockForecastRow, Summary } from '../../lib/types';
import { Empty, ErrorAlert, Kpi, Loading, PageHead, Section, Segmented, StatusBadge } from '../../components/ui';
import { DateRangeBar, lastMonthRange } from '../../components/DatePicker';

type Preset = 'today' | 'month' | 'custom';

/** Khách quá số ngày này chưa quay lại thì vào danh sách chăm sóc. */
const INACTIVE_DAYS = 60;

const million = (n: number) => `${(n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tr`;

function niceMax(v: number): number {
  if (v <= 0) return 1_000_000;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

export function Dashboard() {
  const today = todayVN();
  const [preset, setPreset] = useState<Preset>('month');
  const [from, setFrom] = useState(today.slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const range = preset === 'today' ? { from: today, to: today } : preset === 'month' ? { from: today.slice(0, 8) + '01', to: today } : { from, to };
  // Chủ salon lọc theo một chi nhánh hoặc xem toàn hệ thống ('' = tất cả).
  const { branches } = useStaffBranch();
  const [branchId, setBranchId] = useState('');
  const query = { ...range, branchId };
  const sum = useLoad(() => api<Summary>('/reports/summary', { query }), [range.from, range.to, branchId]);
  const cancels = useLoad(() => api<Cancellation[]>('/reports/cancellations', { query }), [range.from, range.to, branchId]);
  const compare = useLoad(() => api<BranchComparison>('/reports/branches', { query: range }), [range.from, range.to]);
  const customers = useLoad(() => api<CustomerAnalysis>('/reports/customers', { query: { ...query, inactiveDays: INACTIVE_DAYS } }), [range.from, range.to, branchId]);
  const forecast = useLoad(() => api<StockForecastRow[]>('/reports/intelligence/stock-forecast', { query: { branchId: branchId || undefined } }), [branchId]);
  const anomalies = useLoad(() => api<StaffAnomalyAlert[]>('/reports/intelligence/anomalies', { query: { branchId: branchId || undefined } }), [branchId]);
  const s = sum.data;
  const scopeName = branchId ? branches.find((b) => String(b.id) === branchId)?.name ?? 'Chi nhánh' : 'Toàn hệ thống';

  async function exportRevenue() {
    if (!s) return;
    await exportDashboardExcel({
      summary: s,
      scopeName,
      branchId,
      compare: compare.data,
      customers: customers.data,
    });
  }
  const label = preset === 'today' ? 'hôm nay' : preset === 'month' ? `tháng ${Number(today.slice(5, 7))}` : `${range.from.split('-').reverse().join('/')} – ${range.to.split('-').reverse().join('/')}`;

  return (
    <div className="page stack">
      <PageHead
        eyebrow={`${shortDay(today)} · Dữ liệu ${label}`}
        title="Tổng quan kinh doanh"
        actions={
          <>
          <label className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
            <span className="small muted" style={{ whiteSpace: 'nowrap' }}>Chi nhánh</span>
            <select className="input" style={{ width: 'auto', minWidth: 176, height: 38 }} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">Toàn hệ thống</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          <button type="button" className="btn btn-outline btn-sm" disabled={!s} onClick={exportRevenue}>Xuất Excel</button>
          <Segmented<Preset>
            label="Khoảng thời gian"
            value={preset}
            onChange={setPreset}
            options={[
              { value: 'today', label: 'Hôm nay' },
              { value: 'month', label: 'Tháng này' },
              { value: 'custom', label: 'Tùy chọn' },
            ]}
          />
          </>
        }
      />
      {preset === 'custom' && (
        <DateRangeBar
          from={from}
          to={to}
          onChange={(next) => {
            setFrom(next.from);
            setTo(next.to);
          }}
          presets={[
            { label: '7 ngày', from: addDays(today, -6), to: today },
            { label: '30 ngày', from: addDays(today, -29), to: today },
            { label: 'Tháng trước', ...lastMonthRange(today) },
          ]}
        />
      )}
      <ErrorAlert error={sum.error} />
      {sum.loading && !s && <Loading />}
      {s && (
        <>
          <div className="kpi-grid">
            <Kpi label="Doanh thu" value={vnd(s.revenue)} sub="Hóa đơn đã thanh toán" tone="gold" />
            <Kpi label="Số hóa đơn" value={s.invoices} sub={s.invoices ? `TB ${vnd(Math.round(s.revenue / s.invoices))}/hóa đơn` : 'Chưa có hóa đơn'} />
            <Kpi label="Lượt lịch / walk-in" value={`${s.appointments.booked} / ${s.appointments.walkIn}`} sub={`${s.appointments.completed} hoàn thành · ${s.appointments.pending} chờ xác nhận`} />
            <Kpi label="Hủy / vắng mặt" value={`${s.appointments.cancelled} / ${s.appointments.noShow}`} sub={`Trên ${s.appointments.total} lịch`} tone={s.appointments.noShow ? 'bad' : undefined} />
            <Kpi
              label="Chi phí"
              value={vnd(s.expenses)}
              sub={`Vận hành · HH ${vnd(s.commissions)} · Giá vốn ${vnd(s.cogs ?? 0)} · Nhập kho ${vnd(s.purchases)} · Lương CB ${vnd(s.salaries)}${s.salaryAdjustments ? ` · Thưởng/phạt ${vnd(s.salaryAdjustments)}` : ''}`}
            />
            <Kpi
              label="Lợi nhuận ước tính"
              value={vnd(s.profitEstimate)}
              sub={`${s.forfeitedDeposits ? `Gồm cọc giữ ${vnd(s.forfeitedDeposits)} · ` : ''}DT − vận hành − HH − COGS − lương${s.tips ? ` (tip tách riêng: ${vnd(s.tips)})` : ''}`}
              tone={s.profitEstimate < 0 ? 'bad' : undefined}
            />
          </div>

          <div className="two-col wide-left">
            <RevenueChart s={s} />
            <Section title="Dịch vụ tạo doanh thu">
              {s.byService.length === 0 ? (
                <p className="muted small">Chưa có dữ liệu.</p>
              ) : (
                <div className="stack" style={{ gap: 14 }}>
                  {s.byService.slice(0, 6).map((x) => (
                    <div key={x.name} className="stack" style={{ gap: 6 }}>
                      <div className="spread small">
                        <span>{x.name}</span>
                        <strong className="num">{million(x.revenue)}</strong>
                      </div>
                      <div className="hbar" aria-hidden="true">
                        <div style={{ width: `${(x.revenue / s.byService[0].revenue) * 100}%` }} />
                      </div>
                      <div className="muted small">{x.count} lượt</div>
                    </div>
                  ))}
                </div>
              )}
            </Section>
          </div>

          <Section title={`Doanh thu & hoa hồng theo nhân viên · ${label}`} actions={<Link to="/hoa-hong">Đối soát hoa hồng</Link>}>
            {s.byEmployee.length === 0 ? (
              <p className="muted small">Chưa có hoa hồng nào được chốt trong khoảng này.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>Nhân viên</th><th>Vai trò</th><th className="num">Lượt thợ chính</th><th className="num">Lượt thợ phụ</th><th className="num">Doanh thu</th><th className="num">Hoa hồng</th></tr>
                  </thead>
                  <tbody>
                    {s.byEmployee.map((e) => (
                      <tr key={e.id}>
                        <td>{e.fullName} <span className="muted small">{e.code}</span></td>
                        <td><span className="badge neutral">{POSITION_LABEL[e.position]}</span></td>
                        <td className="num">{e.leadCount}</td>
                        <td className="num">{e.assistCount}</td>
                        <td className="num">{e.revenue ? vnd(e.revenue) : '—'}</td>
                        <td className="num">{vnd(e.commission)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <BranchCompare data={compare.data} error={compare.error} />
          <CustomerPanel data={customers.data} error={customers.error} />

          <div className="two-col even">
            <StockForecastPanel data={forecast.data} error={forecast.error} />
            <AnomalyPanel data={anomalies.data} error={anomalies.error} />
          </div>

          <div className="insights-wrap">
            <div className="insights-grid">
              <Section title="Khung giờ đông khách">
                <BusyHours s={s} />
              </Section>
              <Section title="Cảnh báo tồn kho" actions={<Link to="/kho">Nhập kho</Link>}>
                {s.lowStock.length === 0 ? (
                  <p className="muted small">Không có mặt hàng nào dưới mức tối thiểu.</p>
                ) : (
                  <ul className="plain-list stack" style={{ gap: 10 }}>
                    {s.lowStock.map((p) => (
                      <li key={p.id} className="spread" style={{ flexWrap: 'nowrap' }}>
                        <span className="stack" style={{ gap: 0, minWidth: 0 }}>
                          <span className="ellipsis">{p.name}</span>
                          <span className="muted small">Còn {p.stock} {p.unit} · tối thiểu {p.minStock}</span>
                        </span>
                        <span className="badge warn">Sắp hết</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
              <Section title="Khiếu nại & thiết bị">
                <ul className="plain-list stack" style={{ gap: 10 }}>
                  {s.complaints.map((c) => (
                    <li key={c.status} className="spread">
                      <StatusBadge map={COMPLAINT_STATUS} value={c.status} />
                      <span className="num">{c.count} khiếu nại</span>
                    </li>
                  ))}
                  {s.complaints.length === 0 && <li className="muted small">Chưa có khiếu nại.</li>}
                  {s.equipmentIssues.map((e) => (
                    <li key={e.id} className="spread" style={{ flexWrap: 'nowrap' }}>
                      <span className="ellipsis">{e.code} · {e.name}</span>
                      <StatusBadge map={EQUIPMENT_STATUS} value={e.status} />
                    </li>
                  ))}
                  {s.equipmentIssues.length === 0 && <li className="muted small">Thiết bị đều hoạt động bình thường.</li>}
                </ul>
              </Section>
            </div>
          </div>
          <Section title={`Lịch hủy / vắng mặt · ${label}`}>
            {!cancels.data?.length ? (
              <p className="muted small">Không có lịch hủy hay vắng mặt.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Mã</th><th>Giờ hẹn</th><th>Khách</th><th>Trạng thái</th><th>Lý do</th><th className="num">Số lần vắng</th></tr></thead>
                  <tbody>
                    {cancels.data.map((c) => (
                      <tr key={c.id}>
                        <td>{c.code}</td>
                        <td className="small">{dateTime(c.startAt)}</td>
                        <td>{c.fullName} <span className="muted small">{c.phone}</span></td>
                        <td><StatusBadge map={APPOINTMENT_STATUS} value={c.status} /></td>
                        <td className="small">{c.statusReason ?? '—'}</td>
                        <td className="num">{c.noShowCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        </>
      )}
    </div>
  );
}

interface Cancellation { id: number; code: string; startAt: string; status: string; statusReason: string | null; fullName: string; phone: string; noShowCount: number }

function RevenueChart({ s }: { s: Summary }) {
  // Điền đủ các ngày trong khoảng (tối đa 62 ngày) để trục X liên tục
  const days: { date: string; revenue: number; invoices: number }[] = [];
  const span = Math.round((Date.parse(s.to) - Date.parse(s.from)) / 86400000) + 1;
  if (span <= 62) {
    for (let d = s.from; d <= s.to; d = addDays(d, 1)) days.push(s.byDay.find((x) => x.date === d) ?? { date: d, revenue: 0, invoices: 0 });
  } else days.push(...s.byDay);
  const max = niceMax(Math.max(0, ...days.map((d) => d.revenue)));
  const best = days.reduce((b, d) => (d.revenue > (b?.revenue ?? -1) ? d : b), days[0]);
  const summary = days.length
    ? `Biểu đồ cột doanh thu theo ngày từ ${s.from.split('-').reverse().join('/')} đến ${s.to.split('-').reverse().join('/')}. Tổng ${vnd(s.revenue)}. Cao nhất ${best?.date.split('-').reverse().join('/')} với ${vnd(best?.revenue ?? 0)}.`
    : 'Chưa có doanh thu';
  const every = days.length > 10 ? Math.ceil(days.length / 8) : 1;
  const ticks = [max, max / 2, 0];
  const unit = max >= 1e6 ? { div: 1e6, name: 'triệu ₫' } : { div: 1e3, name: 'nghìn ₫' };

  return (
    <Section title="Doanh thu theo ngày" actions={<span className="muted small">{unit.name} · đã thanh toán</span>}>
      {days.length === 0 ? (
        <Empty>Chưa có doanh thu trong khoảng này.</Empty>
      ) : (
        <figure className="chart" style={{ margin: 0 }}>
          <div className="chart-body">
            <div className="chart-y" aria-hidden="true">
              {ticks.map((t) => (
                <span key={t}>{(t / unit.div).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}</span>
              ))}
            </div>
            <div className="chart-plot" role="img" aria-label={summary}>
              <div className="chart-grid" aria-hidden="true"><span /><span /><span /></div>
              {days.map((d) => {
                const dow = new Date(d.date + 'T12:00:00Z').getUTCDay();
                return (
                  <div key={d.date} className="chart-col" title={`${d.date.split('-').reverse().join('/')}: ${vnd(d.revenue)} · ${d.invoices} hóa đơn`}>
                    <div className={`chart-bar${dow === 0 || dow === 6 ? ' weekend' : ''}${d.revenue > 0 ? ' has' : ''}`} style={{ height: `${(d.revenue / max) * 100}%` }} />
                  </div>
                );
              })}
            </div>
          </div>
          <div className="chart-x" aria-hidden="true">
            {days.map((d, i) => (
              <span key={d.date}>{i % every === 0 ? Number(d.date.slice(8)) : ''}</span>
            ))}
          </div>
          <figcaption className="row small muted" style={{ gap: 16 }}>
            <span className="legend-item"><span className="dot" style={{ background: 'var(--gold)' }} aria-hidden="true" />Cuối tuần</span>
            <span className="legend-item"><span className="dot" style={{ background: 'var(--bar)' }} aria-hidden="true" />Ngày thường</span>
            <span>Trục ngang: ngày · trục dọc: {unit.name}</span>
          </figcaption>
        </figure>
      )}
    </Section>
  );
}

function BusyHours({ s }: { s: Summary }) {
  const hours = Array.from({ length: 12 }, (_, i) => 8 + i);
  const max = Math.max(1, ...s.busyHours.map((h) => h.count));
  const total = s.busyHours.reduce((t, h) => t + h.count, 0);
  if (!total) return <p className="muted small">Chưa có lượt phục vụ trong khoảng này.</p>;
  const peak = s.busyHours.reduce((b, h) => (h.count > b.count ? h : b), s.busyHours[0]);
  return (
    <div className="stack" style={{ gap: 6 }} role="img" aria-label={`Khung giờ đông nhất ${peak.hour}:00 với ${peak.count} lượt`}>
      {hours.map((h) => {
        const c = s.busyHours.find((x) => x.hour === h)?.count ?? 0;
        return (
          <div key={h} className="busy-row" aria-hidden="true">
            <span className="small muted">{String(h).padStart(2, '0')}:00</span>
            <div className="hbar thin"><div style={{ width: `${(c / max) * 100}%` }} /></div>
            <span className="small num">{c}</span>
          </div>
        );
      })}
    </div>
  );
}

const pct = (r: number) => `${(r * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;

function BranchCompare({ data, error }: { data: BranchComparison | null; error: string | null }) {
  const top = Math.max(1, ...(data?.branches ?? []).map((b) => b.revenue));
  return (
    <Section title="So sánh chi nhánh">
      <ErrorAlert error={error} />
      {data && (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Chi nhánh</th><th className="num">Doanh thu</th><th className="num">Số hóa đơn</th><th className="num">Số khách</th><th className="num">Hoa hồng</th></tr></thead>
            <tbody>
              {data.branches.map((b) => (
                <tr key={b.id}>
                  <td>{b.name} <span className="muted small">{b.code}</span>
                    <div className="hbar thin" aria-hidden="true"><div style={{ width: `${(b.revenue / top) * 100}%` }} /></div>
                  </td>
                  <td className="num">{vnd(b.revenue)}</td>
                  <td className="num">{b.invoices}</td>
                  <td className="num">{b.customers}</td>
                  <td className="num">{vnd(b.commission)}</td>
                </tr>
              ))}
              <tr>
                <td><strong>Toàn hệ thống</strong></td>
                <td className="num"><strong>{vnd(data.total.revenue)}</strong></td>
                <td className="num"><strong>{data.total.invoices}</strong></td>
                <td className="num"><strong>{data.total.customers}</strong></td>
                <td className="num"><strong>{vnd(data.total.commission)}</strong></td>
              </tr>
            </tbody>
          </table>
          <p className="muted small" style={{ margin: '8px 0 0' }}>Số khách toàn hệ thống đếm mỗi khách một lần, nên có thể nhỏ hơn tổng các chi nhánh nếu khách ghé nhiều chi nhánh.</p>
        </div>
      )}
    </Section>
  );
}

function CustomerPanel({ data, error }: { data: CustomerAnalysis | null; error: string | null }) {
  return (
    <Section title="Phân tích khách hàng">
      <ErrorAlert error={error} />
      {data && (
        <div className="stack">
          <div className="kpi-grid">
            <Kpi label="Khách trong kỳ" value={data.customers} sub="Khách có hồ sơ đã thanh toán" />
            <Kpi label="Tỷ lệ khách quay lại" value={pct(data.returningRate)} sub={`${data.returning}/${data.customers} khách đã từng thanh toán trước kỳ`} tone="gold" />
            <Kpi label="Giá trị TB mỗi khách" value={vnd(data.averagePerCustomer)} sub="Doanh thu ÷ số khách trong kỳ" />
          </div>
          <h3 className="step-title">Khách hơn {data.inactiveDays} ngày chưa quay lại</h3>
          {data.inactive.length === 0 ? (
            <p className="muted small">Không có khách nào.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Khách</th><th>SĐT</th><th>Lần cuối</th><th className="num">Số ngày</th><th className="num">Lần ghé</th><th className="num">Tổng chi tiêu</th></tr></thead>
                <tbody>
                  {data.inactive.map((k) => (
                    <tr key={k.id}>
                      <td>{k.fullName} <span className="muted small">{k.code}</span></td>
                      <td>{k.phone}</td>
                      <td className="small">{dateTime(k.lastVisitAt)}</td>
                      <td className="num">{k.daysSince}</td>
                      <td className="num">{k.visitCount}</td>
                      <td className="num">{vnd(k.totalSpend)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="muted small" style={{ margin: '8px 0 0' }}>Hiển thị tối đa 100 khách, chi tiêu nhiều nhất trước.</p>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

function StockForecastPanel({ data, error }: { data: StockForecastRow[] | null; error: string | null }) {
  const rows = (data ?? []).filter((r) => r.risk !== 'OK' || r.dailyBurn > 0).slice(0, 10);
  return (
    <Section title="Dự báo hết thuốc & vật tư (30 ngày)" actions={<Link to="/kho">Quản lý kho</Link>}>
      <ErrorAlert error={error} />
      {data && rows.length === 0 && <p className="muted small">Chưa có dữ liệu tiêu hao hoặc mọi mặt hàng đều ổn định.</p>}
      {rows.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Vật tư</th><th className="num">Tồn</th><th className="num">Tiêu hao/ngày</th><th className="num">Còn (ngày)</th><th>Mức độ</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.productId}>
                  <td>
                    <div>{r.name}</div>
                    <div className="muted small">{r.sku}</div>
                  </td>
                  <td className="num">{r.stock} {r.unit}</td>
                  <td className="num">{r.dailyBurn}</td>
                  <td className="num">{r.daysRemaining != null ? r.daysRemaining : '—'}</td>
                  <td><StatusBadge map={STOCK_RISK_LABEL} value={r.risk} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

function AnomalyPanel({ data, error }: { data: StaffAnomalyAlert[] | null; error: string | null }) {
  return (
    <Section title="Cảnh báo bất thường theo thợ (30 ngày)">
      <ErrorAlert error={error} />
      {data && data.length === 0 && (
        <p className="muted small">Chưa ghi nhận bất thường về hủy lịch, vắng mặt, khiếu nại hoặc bảo hành.</p>
      )}
      {data && data.length > 0 && (
        <div className="stack" style={{ gap: 10 }}>
          {data.map((a) => (
            <div key={a.employeeId} className="subpanel stack" style={{ gap: 4 }}>
              <div className="spread">
                <strong>{a.fullName} <span className="muted small">{a.code}</span></strong>
                <StatusBadge map={ANOMALY_SEVERITY_LABEL} value={a.severity} />
              </div>
              <div className="small muted">
                Hủy {a.cancelRate}% · Vắng {a.noShowRate}% · Khiếu nại {a.complaintCount} · Bảo hành {a.warrantyReworkCount}
              </div>
              <div className="small">{a.reasons.join(' · ')}</div>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}
