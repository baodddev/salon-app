import { Link, useLocation } from 'react-router-dom';
import { useLanguage } from '../lib/language';

export default function NotFound() {
  const { pathname } = useLocation();
  const { t } = useLanguage();
  return (
    <section className="container notfound stack-md" aria-labelledby="nf-title">
      <h1 id="nf-title">{t('text257')}</h1>
      <p className="lead">
        {t('text258')} <code className="code-inline">{pathname}</code> {t('text259')}
      </p>
      <div className="cluster">
        <Link to="/" className="btn btn-primary btn-lg">
          {t('text034')}
        </Link>
        <Link to="/dat-lich" className="btn btn-secondary btn-lg">
          {t('text090')}
        </Link>
      </div>
    </section>
  );
}
