import { useLanguage } from '../lib/language';
import { customerError } from '../lib/errors';
import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '@salon/shared/api';
import { date, todayVN } from '@salon/shared/format';
import type { Customer } from '../lib/types';

function maskPhone(p: string) {
  return p.length >= 7 ? `${p.slice(0, 2)}•• ••• ${p.slice(-3)}` : p;
}

/** Hồ sơ khách: xem và sửa họ tên, ngày sinh (PATCH /customers/me). */
export default function ProfileCard({ customer, onSaved }: { customer: Customer; onSaved: () => void }) {
  const { language, t, translateStored } = useLanguage();
  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState(customer.fullName);
  const [birthDate, setBirthDate] = useState(customer.birthDate ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!fullName.trim()) return setMsg({ tone: 'bad', text: t('text066') });
    setBusy(true);
    setMsg(null);
    try {
      await api('/customers/me', { method: 'PATCH', body: { fullName: fullName.trim(), birthDate: birthDate || undefined } });
      setEditing(false);
      setMsg({ tone: 'ok', text: t('text067') });
      onSaved();
    } catch (err) {
      setMsg({ tone: 'bad', text: customerError(err, language) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="ho-so" className="card stack gap-12" aria-labelledby="profile-title">
      <h2 id="profile-title" className="step-title">
        {t('text068')}
      </h2>
      {editing ? (
        <form className="stack gap-12" onSubmit={save}>
          <label className="field">
            <span>{t('text069')}</span>
            <input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" />
          </label>
          <label className="field">
            <span>{t('text070')}</span>
            <input className="input" type="date" max={todayVN()} value={birthDate} onChange={(e) => setBirthDate(e.target.value)} />
          </label>
          <div className="row gap-8">
            <button type="submit" className="btn btn-dark btn-sm" disabled={busy}>
              {busy ? t('text071') : t('text072')}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
              {t('text073')}
            </button>
          </div>
        </form>
      ) : (
        <dl className="sum-meta sum-meta--plain">
          <div className="sum-row">
            <dt className="muted">{t('text074')}</dt>
            <dd>{maskPhone(customer.phone)}</dd>
          </div>
          <div className="sum-row">
            <dt className="muted">{t('text070')}</dt>
            <dd>{customer.birthDate ? date(customer.birthDate) : t('text075')}</dd>
          </div>
          <div className="sum-row">
            <dt className="muted">{t('text076')}</dt>
            <dd>{customer.lastVisitAt ? date(customer.lastVisitAt) : t('text077')}</dd>
          </div>
          <div className="sum-row">
            <dt className="muted">{t('text078')}</dt>
            <dd>{customer.visitCount}</dd>
          </div>
        </dl>
      )}
      {msg && (
        <div className={`alert ${msg.tone}`} role={msg.tone === 'bad' ? 'alert' : 'status'}>
          {translateStored(msg.text)}
        </div>
      )}
      {!editing && (
        <div className="row gap-8">
          <button type="button" className="btn btn-ghost btn-sm btn-inline" onClick={() => setEditing(true)}>
            {t('text079')}
          </button>
          <span className="muted" aria-hidden="true">
            {' '}
            ·{' '}
          </span>
          <Link to="/doi-mat-khau" className="profile-link">
            {t('text005')}
          </Link>
        </div>
      )}
    </section>
  );
}
