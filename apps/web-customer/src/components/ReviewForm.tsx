import { useState, type FormEvent } from 'react';
import { api } from '@salon/shared/api';
import { useLanguage } from '../lib/language';
export type Eligible = { invoiceId: number; reviewed: boolean; stylists: { id: number; name: string }[] };
export default function ReviewForm({ invoiceId, eligible }: { invoiceId: number; eligible: Eligible | undefined }) {
  const { language } = useLanguage(); const vi = language === 'vi';
  const [reviewed, setReviewed] = useState(false); const [rating, setRating] = useState(5); const [stylistId, setStylistId] = useState(''); const [comment, setComment] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) { e.preventDefault(); setBusy(true); setError(''); try { await api('/reviews', { body: { invoiceId, stylistId: Number(stylistId || eligible?.stylists[0]?.id), rating, comment } }); setReviewed(true); } catch (e) { setError(e instanceof Error ? e.message : 'Error'); } finally { setBusy(false); } }
  if (!eligible) return null;
  if (eligible.reviewed || reviewed) return <span>{vi ? 'Đã đánh giá' : 'Reviewed'}</span>;
  if (!eligible.stylists.length) return null;
  return <details><summary>{vi ? 'Đánh giá' : 'Review'}</summary><form className="stack gap-8" onSubmit={submit}>
    <label>{vi ? 'Thợ' : 'Stylist'} <select className="input" value={stylistId || String(eligible.stylists[0]?.id ?? '')} onChange={e => setStylistId(e.target.value)}>{eligible.stylists.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    <label>{vi ? 'Số sao' : 'Rating'} <select className="input" value={rating} onChange={e => setRating(Number(e.target.value))}>{[5,4,3,2,1].map(n => <option key={n} value={n}>{n} ★</option>)}</select></label>
    <label>{vi ? 'Bình luận' : 'Comment'} <textarea className="input" maxLength={1000} value={comment} onChange={e => setComment(e.target.value)} /></label>
    {error && <p role="alert">{error}</p>}<button className="btn btn-outline" disabled={busy}>{vi ? 'Gửi đánh giá' : 'Submit review'}</button>
  </form></details>;
}
