import { translateCatalog, useLanguage } from '../lib/language';
import { customerError } from '../lib/errors';
import { FormEvent, useState } from 'react';
import { api, ApiError } from '@salon/shared/api';
import { COMPLAINT_STATUS, date } from '@salon/shared/format';
import type { Complaint, InvoiceSummary } from '../lib/types';
import StatusBadge from './StatusBadge';

interface Props {
  invoices: InvoiceSummary[];
  complaints: Complaint[];
  onSent: () => void;
}

/** Gửi phản hồi / khiếu nại và theo dõi trạng thái xử lý. */
export default function FeedbackCard({ invoices, complaints, onSent }: Props) {
  const { language, t, translateStored } = useLanguage();
  const [invoiceId, setInvoiceId] = useState('');
  const [subject, setSubject] = useState('');
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (!subject.trim() || !content.trim()) return setMsg({ tone: 'bad', text: t('text042') });
    setBusy(true);
    try {
      const c = await api<Complaint>('/complaints', {
        body: { subject: subject.trim(), content: content.trim(), invoiceId: invoiceId ? Number(invoiceId) : undefined },
      });
      setSubject('');
      setContent('');
      setInvoiceId('');
      setMsg({ tone: 'ok', text: t('dynamic005', { p0: c.code }) });
      onSent();
    } catch (err) {
      setMsg({ tone: 'bad', text: customerError(err, language) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="phan-hoi" className="card stack gap-12" aria-labelledby="fb-title">
      <h2 id="fb-title" className="step-title">
        {t('text043')}
      </h2>
      <form className="stack gap-12" onSubmit={submit} noValidate>
        <label className="field">
          <span>{t('text044')}</span>
          <select className="input" value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)}>
            <option value="">{t('text045')}</option>
            {invoices.map((i) => (
              <option key={i.id} value={i.id}>
                {i.paidAt ? date(i.paidAt).slice(0, 5) : ''} · {translateCatalog(i.items[0]?.description ?? '', language)} · {i.code}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t('text046')}</span>
          <input className="input" value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} placeholder={t('text047')} />
        </label>
        <label className="field">
          <span>{t('text048')}</span>
          <textarea className="input" rows={3} value={content} onChange={(e) => setContent(e.target.value)} />
        </label>
        {msg && (
          <div className={`alert ${msg.tone}`} role={msg.tone === 'bad' ? 'alert' : 'status'}>
            {translateStored(msg.text)}
          </div>
        )}
        <button type="submit" className="btn btn-dark" disabled={busy}>
          {busy ? t('text049') : t('text043')}
        </button>
      </form>
      {complaints.length > 0 && (
        <ul className="fb-list" aria-label={t('text050')}>
          {complaints.map((c) => (
            <li key={c.id} className="fb-item">
              <div className="stack gap-2">
                <span>
                  {t('text051')} {c.code} ({date(c.createdAt).slice(0, 5)})
                </span>
                <span className="small muted">{c.subject}</span>
                {c.resolution && <span className="small muted">{t('text052')}: {c.resolution}</span>}
              </div>
              <StatusBadge status={c.status} map={COMPLAINT_STATUS} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
