import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { date, vnd } from '@salon/shared/format';
import type { Appointment, InvoiceSummary } from '../lib/types';
import { translateCatalog, useLanguage } from '../lib/language';
import ReviewForm, { type Eligible } from './ReviewForm';

/** Lịch sử sử dụng dịch vụ (hóa đơn đã thanh toán và lối tắt đặt lại). */
export default function HistoryTable({
  invoices,
  appointments,
}: {
  invoices: InvoiceSummary[] | null;
  appointments: Appointment[];
}) {
  const { language, t } = useLanguage();
  const vi = language === 'vi';
  const [eligible, setEligible] = useState<Eligible[]>([]);
  const [reviewError, setReviewError] = useState(false);

  useEffect(() => {
    api<Eligible[]>('/reviews/eligible')
      .then(setEligible)
      .catch(() => setReviewError(true));
  }, []);

  return (
    <section id="lich-su" className="surface-panel stack-lg" aria-labelledby="history-title">
      <h2 id="history-title">{t('text053')}</h2>

      {invoices === null ? (
        <p className="muted text-sm">{t('text054')}</p>
      ) : invoices.length === 0 ? (
        <p className="muted text-sm">{t('text055')}</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">{t('text037')}</th>
                <th scope="col">{t('text028')}</th>
                <th scope="col">{vi ? 'Thợ' : 'Stylist'}</th>
                <th scope="col">{vi ? 'Đánh giá' : 'Review'}</th>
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
                  <td className="tabular">{i.paidAt ? date(i.paidAt) : '-'}</td>
                  <td>
                    {i.items
                      .map((x) =>
                        x.quantity > 1
                          ? `${translateCatalog(x.description, language)} x${x.quantity}`
                          : translateCatalog(x.description, language),
                      )
                      .join(', ')}
                  </td>
                  <td>{i.stylists.join(', ') || '-'}</td>
                  <td>
                    <ReviewForm invoiceId={i.id} eligible={eligible.find((e) => e.invoiceId === i.id)} />
                  </td>
                  <td className="num">
                    <strong>{vnd(i.total)}</strong>
                  </td>
                  <td className="num">{i.code}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {appointments.length > 0 && (
        <div className="stack-sm">
          <h3>{vi ? 'Đặt lại lịch đã hoàn thành' : 'Rebook completed appointments'}</h3>
          <ul className="fb-list">
            {appointments.map((a) => {
              const params = new URLSearchParams();
              params.set('services', [...new Set(a.items.map((item) => item.service.id))].join(','));
              if (a.branch?.id) params.set('branch', String(a.branch.id));
              const stylistIds = [...new Set(a.items.map((item) => item.leadStylist?.id).filter(Boolean))];
              if (stylistIds.length === 1) params.set('stylist', String(stylistIds[0]));

              return (
                <li className="fb-item" key={a.id}>
                  <div className="stack-xs">
                    <span className="text-sm">
                      {a.items.map((item) => translateCatalog(item.service.name, language)).join(', ')}
                    </span>
                    <span className="text-xs muted tabular">
                      {date(a.startAt)}
                      {a.branch ? `, ${a.branch.name}` : ''}
                    </span>
                  </div>
                  <Link className="btn btn-secondary btn-sm" to={`/dat-lich?${params}`}>
                    {vi ? 'Đặt lại' : 'Book again'}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {reviewError && (
        <p className="alert alert--bad" role="alert">
          {vi ? 'Không tải được mục đánh giá.' : 'Could not load review details.'}
        </p>
      )}
      <p className="text-xs muted">{t('text058')}</p>
    </section>
  );
}
