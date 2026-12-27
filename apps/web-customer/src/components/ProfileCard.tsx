import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { date, todayVN, vnd } from '@salon/shared/format';
import { maskPhone } from '@salon/shared/validation';
import { useLanguage } from '../lib/language';
import { customerError } from '../lib/errors';
import type { Customer } from '../lib/types';

/** Hồ sơ khách: xem và cập nhật họ tên, ngày sinh (PATCH /customers/me). */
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
      await api('/customers/me', {
        method: 'PATCH',
        body: { fullName: fullName.trim(), birthDate: birthDate || undefined },
      });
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
    <section id="ho-so" className="surface-panel stack-md" aria-labelledby="profile-title">
      <h2 id="profile-title">{t('text068')}</h2>

      {editing ? (
        <form className="stack-md" onSubmit={save}>
          <label className="field">
            <span className="field__label">{t('text069')}</span>
            <input
              className="input"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              autoComplete="name"
            />
          </label>
          <label className="field">
            <span className="field__label">{t('text070')}</span>
            <input
              className="input"
              type="date"
              max={todayVN()}
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
            />
          </label>
          <div className="cluster">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
              {busy ? t('text071') : t('text072')}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setEditing(false)}
            >
              {t('text073')}
            </button>
          </div>
        </form>
      ) : (
        <dl className="summary-list">
          <div className="summary-row">
            <dt className="muted">{t('text074')}</dt>
            <dd>{maskPhone(customer.phone)}</dd>
          </div>
          <div className="summary-row">
            <dt className="muted">{t('text070')}</dt>
            <dd>{customer.birthDate ? date(customer.birthDate) : t('text075')}</dd>
          </div>
          <div className="summary-row">
            <dt className="muted">{t('text076')}</dt>
            <dd>{customer.lastVisitAt ? date(customer.lastVisitAt) : t('text077')}</dd>
          </div>
          <div className="summary-row">
            <dt className="muted">{t('text078')}</dt>
            <dd className="tabular">{customer.visitCount}</dd>
          </div>
          {typeof customer.loyaltyPoints === 'number' && (
            <div className="summary-row">
              <dt className="muted">{language === 'vi' ? 'Điểm tích lũy' : 'Loyalty points'}</dt>
              <dd className="tabular">
                {customer.loyaltyPoints.toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US')}{' '}
                {language === 'vi' ? 'điểm' : 'pts'}
              </dd>
            </div>
          )}
          {typeof customer.annualSpend === 'number' && (
            <div className="summary-row">
              <dt className="muted">{language === 'vi' ? 'Chi tiêu năm nay' : 'Annual spend'}</dt>
              <dd className="tabular">{vnd(customer.annualSpend)}</dd>
            </div>
          )}
          {customer.pointsExpireAt && (
            <div className="summary-row">
              <dt className="muted">{language === 'vi' ? 'Hạn điểm' : 'Points expire'}</dt>
              <dd className="tabular">{date(customer.pointsExpireAt)}</dd>
            </div>
          )}
        </dl>
      )}

      {msg && (
        <div className={`alert alert--${msg.tone}`} role={msg.tone === 'bad' ? 'alert' : 'status'}>
          {translateStored(msg.text)}
        </div>
      )}

      {!editing && (
        <div className="cluster">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setEditing(true)}
          >
            {t('text079')}
          </button>
          <Link to="/doi-mat-khau" className="btn-link text-sm">
            {t('text005')}
          </Link>
        </div>
      )}
    </section>
  );
}
