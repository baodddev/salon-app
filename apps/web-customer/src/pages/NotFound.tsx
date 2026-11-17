import { Link, useLocation } from 'react-router-dom';
import { useLanguage } from '../lib/language';

export default function NotFound() {
  const { pathname } = useLocation();
  const { t } = useLanguage();
  return (
    <section className="container page notfound stack gap-20" aria-labelledby="nf-title">
      <div className="label">{t('text256')}</div>
      <h1 id="nf-title">{t('text257')}</h1>
      <p className="muted lead">
        {t('text258')} <code className="code">{pathname}</code> {t('text259')}
      </p>
      <div className="row">
        <Link to="/" className="btn btn-dark btn-lg">
          {t('text034')}
        </Link>
        <Link to="/dat-lich" className="btn btn-gold btn-lg">
          {t('text090')}
        </Link>
      </div>
    </section>
  );
}
