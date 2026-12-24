import { useState, type FormEvent } from 'react';
import { api } from '@salon/shared/api';
import { useLanguage } from '../lib/language';
import { customerError } from '../lib/errors';

export type Eligible = {
  invoiceId: number;
  reviewed: boolean;
  stylists: { id: number; name: string }[];
};

export default function ReviewForm({
  invoiceId,
  eligible,
}: {
  invoiceId: number;
  eligible: Eligible | undefined;
}) {
  const { language } = useLanguage();
  const vi = language === 'vi';
  const [reviewed, setReviewed] = useState(false);
  const [rating, setRating] = useState(5);
  const [stylistId, setStylistId] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/reviews', {
        body: {
          invoiceId,
          stylistId: Number(stylistId || eligible?.stylists[0]?.id),
          rating,
          comment,
        },
      });
      setReviewed(true);
    } catch (err) {
      setError(customerError(err, language));
    } finally {
      setBusy(false);
    }
  }

  if (!eligible) return null;
  if (eligible.reviewed || reviewed) {
    return <span className="badge badge--ok">{vi ? 'Đã đánh giá' : 'Reviewed'}</span>;
  }
  if (!eligible.stylists.length) return null;

  return (
    <details>
      <summary className="btn-link text-xs">{vi ? 'Viết đánh giá' : 'Review'}</summary>
      <form className="stack-sm" style={{ marginTop: 8, minWidth: 200 }} onSubmit={submit}>
        <label className="field">
          <span className="field__label">{vi ? 'Thợ' : 'Stylist'}</span>
          <select
            className="input"
            value={stylistId || String(eligible.stylists[0]?.id ?? '')}
            onChange={(e) => setStylistId(e.target.value)}
          >
            {eligible.stylists.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field__label">{vi ? 'Mức hài lòng' : 'Rating'}</span>
          <select
            className="input"
            value={rating}
            onChange={(e) => setRating(Number(e.target.value))}
          >
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {n}/5
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field__label">{vi ? 'Nhận xét' : 'Comment'}</span>
          <textarea
            className="input"
            maxLength={1000}
            rows={2}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        </label>
        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-secondary btn-sm" disabled={busy}>
          {vi ? 'Gửi đánh giá' : 'Submit review'}
        </button>
      </form>
    </details>
  );
}
