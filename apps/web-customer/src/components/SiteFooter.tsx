import { Link } from 'react-router-dom';
import { useSalonData } from '../lib/salon-data';
import { useLanguage } from '../lib/language';

export default function SiteFooter() {
  const { info } = useSalonData();
  const { t } = useLanguage();
  return (
    <footer id="lien-he" className="site-footer">
      <div className="container footer-grid">
        <div className="stack gap-8">
          <div className="brand">{info?.name ?? 'Atelier Luxury Haircare'}</div>
          <div className="muted">{info?.address ?? '—'}</div>
        </div>
        <div className="stack gap-8">
          <div className="label">{t('text080')}</div>
          <div>{info ? `${t('text081')} · ${info.openTime} – ${info.closeTime}` : '—'}</div>
        </div>
        <div className="stack gap-8">
          <div className="label">Hotline</div>
          <div>{info?.hotline ?? '—'}</div>
        </div>

        <div className="stack gap-8">
          <div className="label">{t('text082')}</div>
          <Link to="/chinh-sach">{t('text083')}</Link>
          <a href={import.meta.env.VITE_STAFF_URL ?? 'http://localhost:5174/'}>{t('text084')}</a>
        </div>
      </div>
    </footer>
  );
}
