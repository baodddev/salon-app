import { Link } from 'react-router-dom';
import { resolveSalonAddress, resolveSalonHotline, useSalonData } from '../lib/salon-data';
import { useLanguage } from '../lib/language';

export default function SiteFooter() {
  const { info, branches } = useSalonData();
  const { language, t } = useLanguage();
  const hotline = resolveSalonHotline(info, branches);
  const address = resolveSalonAddress(info, branches);

  return (
    <footer id="lien-he" className="site-footer">
      <div className="container footer-grid">
        <div className="stack-sm">
          <Link to="/" className="brand">
            {info?.name ?? 'Atelier Luxury Haircare'}
          </Link>
          {address && <p className="muted text-sm">{address}</p>}
          {info && (
            <p className="muted text-sm tabular">
              {t('text081')}: {info.openTime} - {info.closeTime}
            </p>
          )}
        </div>

        <div className="stack-sm">
          <p className="footer-heading">{language === 'vi' ? 'Chi nhánh' : 'Branches'}</p>
          {branches.length > 0 ? (
            <ul className="footer-links">
              {branches.map((b) => (
                <li key={b.id} className="text-sm">
                  <div>{b.name}</div>
                  <div className="muted text-xs tabular">
                    {b.openTime} - {b.closeTime}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted text-sm">{address ?? ''}</p>
          )}
        </div>

        <div className="stack-sm">
          <p className="footer-heading">{language === 'vi' ? 'Liên hệ' : 'Contact'}</p>
          {hotline && (
            <p className="text-sm tabular">
              <a href={`tel:${hotline.replace(/\s+/g, '')}`}>{hotline}</a>
            </p>
          )}
          <ul className="footer-links">
            <li>
              <Link to="/dat-lich">{t('text090')}</Link>
            </li>
            <li>
              <Link to="/tai-khoan">{t('text004')}</Link>
            </li>
          </ul>
        </div>

        <div className="stack-sm">
          <p className="footer-heading">{t('text082')}</p>
          <ul className="footer-links">
            <li>
              <Link to="/chinh-sach">{t('text083')}</Link>
            </li>
            <li>
              <a href={import.meta.env.VITE_STAFF_URL ?? 'http://localhost:5174/'}>{t('text084')}</a>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
