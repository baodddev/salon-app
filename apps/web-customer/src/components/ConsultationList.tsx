import { date, vnd } from '@salon/shared/format';
import type { Consultation } from '../lib/types';
import StatusBadge from './StatusBadge';
import { useLanguage } from '../lib/language';

const RESULT: Record<string, { label: string; tone: string }> = {
  ACCEPTED: { label: 'Đã đồng ý', tone: 'ok' },
  DECLINED: { label: 'Không chọn', tone: 'neutral' },
  FOLLOW_UP: { label: 'Cần tư vấn thêm', tone: 'warn' },
};

/** Các lần stylist tư vấn: nhu cầu, dịch vụ đề xuất và kết quả (FR-26). */
export default function ConsultationList({ items }: { items: Consultation[] }) {
  const { t } = useLanguage();
  return (
    <section id="tu-van" className="card stack" aria-labelledby="consult-title">
      <h2 id="consult-title">{t('text035')}</h2>
      {items.length === 0 ? (
        <p className="muted">{t('text036')}</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{t('text037')}</th>
                <th scope="col">{t('text038')}</th>
                <th scope="col">{t('text039')}</th>
                <th scope="col">{t('text040')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((c) => (
                <tr key={c.id}>
                  <td className="nowrap">
                    {date(c.createdAt)}
                    <div className="muted small-13">{c.consultant.fullName}</div>
                  </td>
                  <td>
                    {c.needs}
                    {c.budget != null && <div className="muted small-13">{t('text041')}: {vnd(c.budget)}</div>}
                  </td>
                  <td style={{ whiteSpace: 'pre-line' }}>{c.proposal}</td>
                  <td>
                    <StatusBadge status={c.result} map={RESULT} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
