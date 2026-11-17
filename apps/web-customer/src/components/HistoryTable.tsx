import { date, vnd } from '@salon/shared/format';
import type { InvoiceSummary } from '../lib/types';
import { translateCatalog, useLanguage } from '../lib/language';

/** Lịch sử sử dụng dịch vụ (hóa đơn đã thanh toán). */
export default function HistoryTable({ invoices }: { invoices: InvoiceSummary[] | null }) {
  const { language, t } = useLanguage();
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
                  <td className="num strong">{vnd(i.total)}</td>
                  <td className="num">{i.code}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="small muted">{t('text058')}</p>
    </section>
  );
}
