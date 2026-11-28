import { useEffect, useState } from 'react';
import { api } from '@salon/shared/api';
import type { Eligible } from './ReviewForm';
import ReviewForm from './ReviewForm';
import { date, vnd } from '@salon/shared/format';
import { Link } from 'react-router-dom';
import type { Appointment, InvoiceSummary } from '../lib/types';
import { translateCatalog, useLanguage } from '../lib/language';

/** Lịch sử sử dụng dịch vụ (hóa đơn đã thanh toán). */
export default function HistoryTable({ invoices, appointments }: { invoices: InvoiceSummary[] | null; appointments: Appointment[] }) {
  const { language, t } = useLanguage();
  const [eligible, setEligible] = useState<Eligible[]>([]);
  const [reviewError, setReviewError] = useState(false);
  useEffect(() => { api<Eligible[]>('/reviews/eligible').then(setEligible).catch(() => setReviewError(true)); }, []);
  return (
    <section id="lich-su" className="card stack split__main" aria-labelledby="history-title">
      <h2 id="history-title">{t('text053')}</h2>
      {invoices === null ? (
        <p className="muted">{t('text054')}</p>
      ) : invoices.length === 0 ? (
        <p className="muted">{t('text055')}</p>
      ) : (
        <div className="table-wrap">
          <table className="table history-table">
            <thead>
              <tr>
                <th scope="col">{t('text037')}</th>
                <th scope="col">{t('text028')}</th>
                <th scope="col">Stylist</th>
                <th scope="col">{language === 'vi' ? 'Đánh giá' : 'Review'}</th>
                <th scope="col" className="num">
                  {t('text056')}
                </th>
                <th scope="col" className="num">
                  {t('text057')}
                </th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((i) => (
                <tr key={i.id}>
                  <td className="nowrap">{i.paidAt ? date(i.paidAt) : '—'}</td>
                  <td>{i.items.map((x) => (x.quantity > 1 ? `${translateCatalog(x.description, language)} ×${x.quantity}` : translateCatalog(x.description, language))).join(', ')}</td>
                  <td>{i.stylists.join(', ') || '—'}</td>
                  <td><ReviewForm invoiceId={i.id} eligible={eligible.find(e => e.invoiceId === i.id)} /></td>
                  <td className="num strong">{vnd(i.total)}</td>
                  <td className="num">{i.code}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {appointments.length > 0 && <div className="stack gap-8">
        <h3>{language === 'vi' ? 'Đặt lại lịch đã hoàn thành' : 'Rebook completed appointments'}</h3>
        {appointments.map((a) => {
          const params = new URLSearchParams();
          params.set('services', [...new Set(a.items.map((item) => item.service.id))].join(','));
          if (a.branch?.id) params.set('branch', String(a.branch.id));
          const stylistIds = [...new Set(a.items.map((item) => item.leadStylist?.id).filter(Boolean))];
          if (stylistIds.length === 1) params.set('stylist', String(stylistIds[0]));
          return <div className="spread" key={a.id}><span>{date(a.startAt)} · {a.items.map((item) => translateCatalog(item.service.name, language)).join(', ')}{a.branch ? ` · ${a.branch.name}` : ''}</span><Link className="btn btn-outline" to={`/dat-lich?${params}`}>{language === 'vi' ? 'Đặt lại' : 'Book again'}</Link></div>;
        })}
      </div>}
      {reviewError && <p role="alert">{language === 'vi' ? 'Không tải được thông tin đánh giá.' : 'Could not load review details.'}</p>}
      <p className="small muted">{t('text058')}</p>
    </section>
  );
}
