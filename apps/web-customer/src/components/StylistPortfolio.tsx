import { useCallback, useEffect, useState } from 'react';
import { api } from '@salon/shared/api';
import { useLanguage } from '../lib/language';

type ReviewData = {
  average: number | null;
  count: number;
  reviews: { id: number; rating: number; comment: string }[];
};

export default function StylistPortfolio({ id }: { id: number }) {
  const { language } = useLanguage();
  const vi = language === 'vi';
  const [data, setData] = useState<ReviewData | null>(null);
  const [photos, setPhotos] = useState<{ id: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    let live = true;
    setLoading(true);
    setError(false);
    Promise.all([
      api<ReviewData>(`/reviews/stylist/${id}`),
      api<{ id: number }[]>(`/portfolio/stylist/${id}`),
    ])
      .then(([reviews, portfolio]) => {
        if (!live) return;
        setData(reviews);
        setPhotos(portfolio);
        setLoading(false);
      })
      .catch(() => {
        if (!live) return;
        setError(true);
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [id]);

  useEffect(() => load(), [load]);

  return (
    <div className="surface-panel stack-md">
      <h3>{vi ? 'Đánh giá và hình ảnh thực tế' : 'Reviews and portfolio'}</h3>
      {loading && <p className="muted text-sm">{vi ? 'Đang tải đánh giá...' : 'Loading reviews...'}</p>}
      {error && (
        <div className="alert alert--bad" role="alert">
          <span>{vi ? 'Không tải được đánh giá của thợ này.' : 'Could not load stylist reviews.'}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
            {vi ? 'Thử lại' : 'Try again'}
          </button>
        </div>
      )}
      {!loading && !error && data && (
        <div className="stack-sm">
          <p className="text-sm tabular">
            {data.average === null
              ? vi
                ? 'Chưa có đánh giá từ khách hàng.'
                : 'No client reviews yet.'
              : `${data.average.toFixed(1)} / 5 (${data.count} ${vi ? 'đánh giá' : 'reviews'})`}
          </p>
          {data.reviews.length > 0 && (
            <ul className="stack-xs" style={{ listStyle: 'none' }}>
              {data.reviews.slice(0, 4).map((r) => (
                <li key={r.id} className="text-sm muted">
                  <strong className="tabular">{r.rating}/5</strong> {r.comment}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!loading && !error && photos.length > 0 && (
        <div className="portfolio-grid">
          {photos.map((p) => (
            <div key={p.id} className="portfolio-pair">
              <figure className="stack-xs">
                <img src={`/api/portfolio/${p.id}/before`} alt={vi ? 'Tóc trước khi làm' : 'Before photo'} />
                <figcaption className="text-xs muted">{vi ? 'Trước' : 'Before'}</figcaption>
              </figure>
              <figure className="stack-xs">
                <img src={`/api/portfolio/${p.id}/after`} alt={vi ? 'Tóc sau khi làm' : 'After photo'} />
                <figcaption className="text-xs muted">{vi ? 'Sau' : 'After'}</figcaption>
              </figure>
            </div>
          ))}
        </div>
      )}
      {!loading && !error && photos.length === 0 && (
        <p className="text-xs muted">{vi ? 'Chưa có ảnh trước và sau.' : 'No before-and-after photos yet.'}</p>
      )}
    </div>
  );
}
