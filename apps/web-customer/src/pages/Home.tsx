import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { todayVN, vnd } from '@salon/shared/format';
import { priceText, useSalonData } from '../lib/salon-data';
import type { Audience, Availability, Service, Stylist } from '../lib/types';
import { translateCatalog, useLanguage } from '../lib/language';

const CATEGORY_LABEL: Record<string, string> = {
  'CẮT': 'Cắt',
  'GỘI SẤY': 'Gội sấy',
  'MÀU': 'Màu',
  'HÓA CHẤT': 'Hóa chất',
  'TẠO KIỂU': 'Tạo kiểu',
  'HAIR SPA': 'Hair spa',
};
const CATEGORY_EN: Record<string, string> = { 'CẮT': 'Cut', 'GỘI SẤY': 'Wash & blow-dry', 'MÀU': 'Colour', 'HÓA CHẤT': 'Chemical treatments', 'TẠO KIỂU': 'Styling', 'HAIR SPA': 'Hair spa' };

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** Thẻ "Khung giờ còn trống hôm nay" — dùng dịch vụ cắt rẻ nhất làm mốc. */
function TodaySlots({ services }: { services: Service[] }) {
  const { language, t } = useLanguage();
  const [avail, setAvail] = useState<Availability | null>(null);
  const [failed, setFailed] = useState(false);
  const cut = useMemo(
    () => services.filter((s) => s.category === 'CẮT').sort((a, b) => a.basePrice - b.basePrice)[0] ?? services[0],
    [services],
  );
  const today = todayVN();

  useEffect(() => {
    if (!cut) return;
    api<Availability>('/appointments/availability', { query: { date: today, serviceIds: cut.id } })
      .then(setAvail)
      .catch(() => setFailed(true));
  }, [cut, today]);

  const free = avail?.slots.filter((s) => s.available).slice(0, 6) ?? [];
  const loading = !avail && !failed;

  return (
    <aside aria-labelledby="today-title" className="sheet stack hero__aside">
      <div className="spread">
        <h2 id="today-title" className="card-title">
          {t('text210')}
        </h2>
        {!loading && <span className={`badge ${free.length ? 'ok' : 'neutral'}`}>{free.length ? t('text211') : t('text212')}</span>}
      </div>
      {loading ? (
        <p className="muted">{t('text213')}</p>
      ) : free.length ? (
        <ul className="today-slots" aria-label={cut ? t('availableFor', { p0: translateCatalog(cut.name, language) }) : undefined}>
          {free.map((s) => (
            <li key={s.time}>
              <Link className="today-slot" to={`/dat-lich?service=${cut.id}&date=${today}&time=${s.time}${avail?.branch?.id ? `&branch=${avail.branch.id}` : ''}`}>
                {s.time}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">
          {t('text214')} <Link to="/dat-lich">{t('text215')}</Link>
        </p>
      )}
      <p className="small muted">
        {t('text216')}
      </p>
    </aside>
  );
}

function ServiceCard({ s }: { s: Service }) {
  const { language, t } = useLanguage();
  return (
    <article className="svc-card">
      <div className="label">{language === 'en' ? CATEGORY_EN[s.category] ?? s.category : s.category}</div>
      <h3>{translateCatalog(s.name, language)}</h3>
      <div className="svc-card__foot">
        <span className="price">{priceText(s, vnd, language)}</span>
        <span className="pill">{s.durationMinutes} {t('text144')}</span>
      </div>
      <Link className="svc-card__book" to={`/dat-lich?service=${s.id}`} aria-label={t('bookService', { p0: translateCatalog(s.name, language) })}>
        {t('text217')}
      </Link>
    </article>
  );
}

function StylistCard({ st }: { st: Stylist }) {
  const { language, t } = useLanguage();
  const cats = [...new Set(st.skills.map((k) => k.category))];
  return (
    <article className="card stack gap-14">
      <div className="row gap-14 nowrap">
        <div className="avatar" aria-hidden="true">
          {initials(st.fullName)}
        </div>
        <div className="stack gap-2">
          <h3 className="card-title">{st.fullName}</h3>
          {st.level && <div className="label">{st.level}</div>}
        </div>
      </div>
      <ul className="chips" aria-label={t('text218')}>
        {cats.map((c) => (
          <li key={c} className="chip">
            {language === 'en' ? CATEGORY_EN[c] ?? c : CATEGORY_LABEL[c] ?? c}
          </li>
        ))}
      </ul>
      {st.bio && <p className="muted small-14">{translateCatalog(st.bio, language)}</p>}
    </article>
  );
}

export default function Home() {
  const { language, t } = useLanguage();
  const { info, branches, services, stylists, loading, error } = useSalonData();
  const [aud, setAud] = useState<Exclude<Audience, 'ALL'>>('LONG');
  const shown = services.filter((s) => s.audience === aud || s.audience === 'ALL');
  const lockH = info?.cancelLockHours ?? 2;
  const grace = info?.graceMinutes ?? 15;

  return (
    <>
      <section className="container hero">
        <div className="hero__copy stack gap-20">
          <div className="label">
            {t('text219')} {info ? `${info.openTime}–${info.closeTime}` : '08:00–20:00'}
          </div>
          <h1 className="hero-title">{t('text220')}</h1>
          <p className="lead muted">
            {t('text221')}
          </p>
          <div className="row">
            <Link to="/dat-lich" className="btn btn-gold btn-lg">
              {t('text129')}
            </Link>
            <a href="#dich-vu" className="btn btn-dark btn-lg">
              {t('text222')}
            </a>
          </div>
        </div>
        {services.length > 0 ? <TodaySlots services={services} /> : <div className="sheet hero__aside muted">{loading ? t('text054') : error}</div>}
      </section>

      <section id="dich-vu" className="band-card">
        <div className="container section stack gap-28">
          <div className="spread align-end">
            <div className="stack gap-8">
              <div className="label">{t('text223')}</div>
              <h2 className="section-title">{t('text224')}</h2>
            </div>
            <div role="group" aria-label={t('text225')} className="segmented">
              <button type="button" aria-pressed={aud === 'LONG'} onClick={() => setAud('LONG')}>
                {t('text141')}
              </button>
              <button type="button" aria-pressed={aud === 'SHORT'} onClick={() => setAud('SHORT')}>
                {t('text142')}
              </button>
            </div>
          </div>
          {error && <div className="alert bad">{error}</div>}
          <div className="grid gap-24" style={{ ['--min' as string]: '240px' }}>
            {shown.map((s) => (
              <ServiceCard key={s.id} s={s} />
            ))}
          </div>
          <p className="small muted">
            {t('text226')}
          </p>
        </div>
      </section>

      <section id="chi-nhanh" className="container section stack gap-28" aria-labelledby="branches-title">
        <h2 id="branches-title" className="section-title">{language === 'vi' ? 'Chi nhánh' : 'Our branches'}</h2>
        {loading ? <p className="muted">{t('text054')}</p> : branches.length === 0 ? <p className="muted">{language === 'vi' ? 'Chưa có chi nhánh hoạt động.' : 'No branches are currently open.'}</p> :
          <div className="grid gap-24">{branches.map((b) => <article className="card stack gap-8" key={b.id}><h3>{b.name}</h3><p>{b.address}</p><p className="muted">{b.openTime}–{b.closeTime}</p><Link className="btn btn-outline" to={`/dat-lich?branch=${b.id}`}>{t('text129')}</Link></article>)}</div>}
      </section>

      <section id="stylist" className="container section stack gap-28">
        <div className="stack gap-8">
          <div className="label">{t('text227')}</div>
          <h2 className="section-title">{t('text228')}</h2>
        </div>
        <div className="grid gap-24">
          {stylists.map((st) => (
            <StylistCard key={st.id} st={st} />
          ))}
        </div>
      </section>

      <section id="thanh-vien" className="band-inverse">
        <div className="container section member">
          <div className="member__copy stack">
            <div className="label">{t('text229')}</div>
            <h2 className="section-title">{t('text230')}</h2>
            <div className="grid" style={{ ['--min' as string]: '200px' }}>
              <div className="stack gap-4">
                <strong className="display-14">{t('text231')}</strong>
                <span className="band-inverse__soft">{t('text232')}</span>
              </div>
              <div className="stack gap-4">
                <strong className="display-14">{t('text233')}</strong>
                <span className="band-inverse__soft">{t('text234')}</span>
              </div>
              <div className="stack gap-4">
                <strong className="display-14">{t('text111')}</strong>
                <span className="band-inverse__soft">{t('dynamic009', { p0: lockH })}</span>
              </div>
            </div>
          </div>
          <div className="member__cta stack gap-12">
            <Link to="/dang-ky" className="btn btn-gold btn-lg">
              {t('text235')}
            </Link>
            <Link to="/dang-nhap" className="btn btn-outline btn-lg band-inverse__outline">
              {t('text236')}
            </Link>
          </div>
        </div>
      </section>

      <section className="container section stack gap-28" aria-labelledby="policy-title">
        <div className="stack gap-8">
          <div className="label">{t('text237')}</div>
          <h2 id="policy-title" className="section-title">
            {t('text238')}
          </h2>
        </div>
        <div className="grid gap-24" style={{ ['--min' as string]: '300px' }}>
          <div className="card stack gap-8">
            <div className="policy-figure">{lockH} {t('text239')}</div>
            <h3 className="card-title">{t('text240')}</h3>
            <p className="muted small-14">
              {t(`Trong vòng ${lockH} tiếng trước giờ hẹn, vui lòng gọi hotline${info ? ` ${info.hotline}` : ''} để lễ tân hỗ trợ.`, `Within ${lockH} hours of your appointment, please call${info ? ` ${info.hotline}` : ' the salon'} for assistance.`)}
            </p>
          </div>
          <div className="card stack gap-8">
            <div className="policy-figure">{grace} {t('text241')}</div>
            <h3 className="card-title">{t('text242')}</h3>
            <p className="muted small-14">{t('dynamic010', { p0: grace })}</p>
          </div>
          <div className="card stack gap-8">
            <div className="policy-figure">{t('text243')}</div>
            <h3 className="card-title">{t('text244')}</h3>
            <p className="muted small-14">
              {t('text245')}
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
