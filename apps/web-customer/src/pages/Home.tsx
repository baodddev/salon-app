import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { todayVN, vnd } from '@salon/shared/format';
import {
  depositRatePercent,
  priceText,
  resolveSalonHotline,
  useSalonData,
} from '../lib/salon-data';
import { effectiveSlotAvailable } from '../lib/booking-machine';
import type { Audience, Availability, Branch, Service, Stylist } from '../lib/types';
import { translateCatalog, useLanguage } from '../lib/language';

const CATEGORY_LABEL: Record<string, string> = {
  'CẮT': 'Cắt tóc',
  'GỘI SẤY': 'Gội sấy',
  'MÀU': 'Nhuộm màu',
  'HÓA CHẤT': 'Uốn & duỗi',
  'TẠO KIỂU': 'Tạo kiểu',
  'HAIR SPA': 'Phục hồi',
};

const CATEGORY_EN: Record<string, string> = {
  'CẮT': 'Cut',
  'GỘI SẤY': 'Wash & blow-dry',
  'MÀU': 'Colour',
  'HÓA CHẤT': 'Perm & chemical',
  'TẠO KIỂU': 'Styling',
  'HAIR SPA': 'Hair spa',
};

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** Khung giờ còn trống hôm nay, cập nhật trực tiếp từ API availability. */
function TodaySlots({ services, branches }: { services: Service[]; branches: Branch[] }) {
  const { language, t } = useLanguage();
  const vi = language === 'vi';
  const [selectedBranchId, setSelectedBranchId] = useState<number | undefined>(() => branches[0]?.id);
  const [avail, setAvail] = useState<Availability | null>(null);
  const [failed, setFailed] = useState(false);

  const activeBranchId = selectedBranchId ?? branches[0]?.id;

  const cut = useMemo(
    () =>
      services
        .filter((s) => s.category === 'CẮT')
        .sort((a, b) => a.basePrice - b.basePrice)[0] ?? services[0],
    [services],
  );
  const today = todayVN();

  useEffect(() => {
    if (!cut) return;
    let alive = true;
    setAvail(null);
    setFailed(false);
    api<Availability>('/appointments/availability', {
      query: { date: today, serviceIds: cut.id, branchId: activeBranchId },
    })
      .then((data) => {
        if (alive) setAvail(data);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [cut, today, activeBranchId]);

  const nowMs = Date.now();
  const free =
    avail?.slots.filter((s) => effectiveSlotAvailable(s, today, nowMs)).slice(0, 6) ?? [];
  const loading = !avail && !failed;

  return (
    <aside aria-labelledby="today-title" className="today-panel">
      <div className="spread">
        <h2 id="today-title">{t('text210')}</h2>
        {!loading && (
          <span className={`badge ${free.length ? 'badge--ok' : 'badge--neutral'}`}>
            {free.length ? t('text211') : t('text212')}
          </span>
        )}
      </div>

      {branches.length > 1 ? (
        <div
          role="group"
          aria-label={vi ? 'Chọn chi nhánh xem giờ trống' : 'Choose branch for today slots'}
          className="segmented segmented--surface segmented--sm"
        >
          {branches.map((b) => (
            <button
              key={b.id}
              type="button"
              aria-pressed={activeBranchId === b.id}
              onClick={() => setSelectedBranchId(b.id)}
            >
              {b.name}
            </button>
          ))}
        </div>
      ) : (
        avail?.branch && (
          <p className="text-xs muted">
            {vi ? 'Chi nhánh' : 'Branch'}: {avail.branch.name}
          </p>
        )
      )}

      {loading ? (
        <div className="today-slots" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skeleton-box skeleton-box--slot" aria-hidden="true" />
          ))}
        </div>
      ) : free.length > 0 && cut ? (
        <ul
          className="today-slots"
          aria-label={t('availableFor', { p0: translateCatalog(cut.name, language) })}
        >
          {free.map((s) => (
            <li key={s.time}>
              <Link
                className="today-slot"
                to={`/dat-lich?service=${cut.id}&date=${today}&time=${s.time}${
                  avail?.branch?.id ? `&branch=${avail.branch.id}` : activeBranchId ? `&branch=${activeBranchId}` : ''
                }`}
              >
                {s.time}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted text-sm">
          {t('text214')}{' '}
          <Link to={`/dat-lich${activeBranchId ? `?branch=${activeBranchId}` : ''}`}>{t('text215')}</Link>.
        </p>
      )}

      <p className="text-xs muted">{t('text216')}</p>
    </aside>
  );
}

function StylistCard({ st, branchName }: { st: Stylist; branchName?: string }) {
  const { language, t } = useLanguage();
  const vi = language === 'vi';
  const cats = [...new Set(st.skills.map((k) => k.category))];
  const bookHref = `/dat-lich?stylist=${st.id}${st.branchId ? `&branch=${st.branchId}` : ''}`;

  return (
    <article className="stylist-card">
      <div className="stack-md">
        <div className="stylist-card__head">
          <div className="stylist-monogram" aria-hidden="true">
            {initials(st.fullName)}
          </div>
          <div className="stack-xs">
            <h3>{st.fullName}</h3>
            <p className="text-xs muted">
              {st.level ?? 'Stylist'}
              {branchName ? `, ${branchName}` : ''}
            </p>
          </div>
        </div>

        <ul className="stylist-skills" aria-label={t('text218')}>
          {cats.map((c) => (
            <li key={c} className="tag">
              {vi ? CATEGORY_LABEL[c] ?? c : CATEGORY_EN[c] ?? c}
            </li>
          ))}
        </ul>

        {st.bio && <p className="text-sm muted">{translateCatalog(st.bio, language)}</p>}
      </div>

      <div>
        <Link to={bookHref} className="btn-link text-sm">
          {vi ? 'Đặt với thợ này' : 'Book with this stylist'}
        </Link>
      </div>
    </article>
  );
}

export default function Home() {
  const { language, t } = useLanguage();
  const vi = language === 'vi';
  const { info, branches, services, stylists, loading, error, retry } = useSalonData();
  const [aud, setAud] = useState<Exclude<Audience, 'ALL'>>('LONG');
  const [branchFilter, setBranchFilter] = useState<number | 'ALL'>('ALL');

  const shownServices = services.filter((s) => s.audience === aud || s.audience === 'ALL');
  const shownStylists =
    branchFilter === 'ALL'
      ? stylists
      : stylists.filter((st) => st.branchId === branchFilter);
  const branchMap = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches]);

  const lockH = info?.cancelLockHours ?? 2;
  const grace = info?.graceMinutes ?? 15;
  const depositPct = depositRatePercent(info?.depositRate);
  const hotline = resolveSalonHotline(info, branches);
  const hoursText = info ? `${info.openTime} - ${info.closeTime}` : '08:00 - 20:00';

  return (
    <>
      {/* 1. Courtyard Opening Triptych */}
      <section className="courtyard" aria-labelledby="hero-title">
        <figure className="courtyard__frame courtyard__frame--studio">
          <img
            src="/images/hero-studio.jpg"
            alt={vi ? 'Bàn làm tóc bằng đá travertine và dụng cụ cắt tại Atelier' : 'Travertine styling counter and precision shears at Atelier'}
            width={768}
            height={1024}
          />
        </figure>

        <div className="courtyard__path">
          <h1 id="hero-title" className="courtyard__title">
            {t('text220')}
          </h1>
          <p className="courtyard__context">{t('text221')}</p>
          <div className="courtyard__actions">
            <Link to="/dat-lich" className="btn btn-primary btn-lg">
              {t('text129')}
            </Link>
            <a href="#dich-vu" className="btn btn-secondary btn-lg">
              {t('text222')}
            </a>
          </div>
          <p className="courtyard__fact tabular">
            {vi
              ? `Mở cửa mỗi ngày ${hoursText}, báo giá rõ trước khi làm.`
              : `Open daily ${hoursText}, clear pricing before we begin.`}
          </p>
        </div>

        <figure className="courtyard__frame courtyard__frame--craft">
          <img
            src="/images/hero-craft.jpg"
            alt={vi ? 'Thợ tóc đang hoàn thiện phom tóc dưới ánh sáng tự nhiên' : 'Stylist finishing a layered haircut in natural daylight'}
            width={768}
            height={1024}
          />
        </figure>
      </section>

      {/* 2. Không gian & lịch trống hôm nay */}
      <section className="home-band home-band--tinted" aria-label={vi ? 'Không gian và lịch trống hôm nay' : 'Studio space and availability today'}>
        <div className="container arrival-grid">
          <figure className="arrival-photo">
            <img
              src="/images/salon-space.jpg"
              alt={vi ? 'Không gian gội cắt tràn ánh sáng tự nhiên tại Atelier' : 'Sunlit salon interior with warm oak and stone finishes'}
              width={1344}
              height={768}
              loading="lazy"
            />
          </figure>
          {services.length > 0 ? (
            <TodaySlots services={services} branches={branches} />
          ) : (
            <div className="today-panel">
              <h2>{t('text210')}</h2>
              {loading ? (
                <p className="muted text-sm">{t('text054')}</p>
              ) : error ? (
                <div className="alert alert--bad" role="alert">
                  <span>{error}</span>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={retry}>
                    {vi ? 'Thử lại' : 'Try again'}
                  </button>
                </div>
              ) : (
                <p className="muted text-sm">{t('text214')}</p>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 3. Dịch vụ & bảng giá */}
      <section id="dich-vu" className="home-band" aria-labelledby="services-title">
        <div className="container stack-lg">
          <div className="spread spread--end">
            <div className="stack-xs">
              <h2 id="services-title">{t('text224')}</h2>
              <p className="muted text-sm prose">{t('text226')}</p>
            </div>
            <div role="group" aria-label={t('text225')} className="segmented segmented--surface">
              <button type="button" aria-pressed={aud === 'LONG'} onClick={() => setAud('LONG')}>
                {t('text141')}
              </button>
              <button type="button" aria-pressed={aud === 'SHORT'} onClick={() => setAud('SHORT')}>
                {t('text142')}
              </button>
            </div>
          </div>

          {error && (
            <div className="alert alert--bad" role="alert">
              <span>{error}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={retry}>
                {vi ? 'Thử lại' : 'Try again'}
              </button>
            </div>
          )}

          <div className="menu-layout">
            {loading ? (
              <div className="stack-md" aria-busy="true">
                {Array.from({ length: 6 }, (_, i) => (
                  <div key={i} className="skeleton-box" aria-hidden="true" />
                ))}
              </div>
            ) : (
              <ul className="menu-list">
                {shownServices.map((s) => (
                  <li key={s.id} className="menu-row">
                    <div className="menu-row__main">
                      <span className="menu-row__name">{translateCatalog(s.name, language)}</span>
                      <div className="menu-row__meta tabular">
                        <span>{vi ? CATEGORY_LABEL[s.category] ?? s.category : CATEGORY_EN[s.category] ?? s.category}</span>
                        <span>
                          {s.durationMinutes} {t('text144')}
                        </span>
                        {s.depositRequired && <span className="badge badge--warn">{t('text145')}</span>}
                      </div>
                    </div>
                    <span className="menu-row__price">{priceText(s, vnd, language)}</span>
                    <Link
                      className="btn btn-secondary btn-sm menu-row__action"
                      to={`/dat-lich?service=${s.id}`}
                      aria-label={t('bookService', { p0: translateCatalog(s.name, language) })}
                    >
                      {t('text090')}
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            <aside className="menu-aside">
              <figure className="menu-aside__photo">
                <img
                  src="/images/hair-ritual.jpg"
                  alt={vi ? 'Mái tóc nhuộm nâu ấm mềm mượt sau khi hoàn thiện tại salon' : 'Soft warm chestnut balayage finish at the salon'}
                  width={1152}
                  height={896}
                  loading="lazy"
                />
              </figure>
              <p className="text-sm muted">
                {vi
                  ? 'Thợ kiểm tra độ khỏe sợi tóc và báo tổng chi phí rõ ràng trước khi bắt đầu. Không thu thêm khi chưa có sự đồng ý của bạn.'
                  : 'Your stylist checks hair health and confirms the exact total before starting. No extra work without your approval.'}
              </p>
              <div>
                <Link to="/dat-lich" className="btn btn-primary">
                  {t('text129')}
                </Link>
              </div>
            </aside>
          </div>
        </div>
      </section>

      {/* 4. Đội ngũ thợ */}
      <section id="stylist" className="home-band home-band--tinted" aria-labelledby="stylists-title">
        <div className="container stack-lg">
          <div className="spread spread--end">
            <div className="stack-xs">
              <h2 id="stylists-title">{t('text228')}</h2>
              <p className="muted text-sm">
                {vi
                  ? 'Chọn thợ đúng sở trường cắt, nhuộm hoặc phục hồi bạn đang cần.'
                  : 'Choose a stylist matched to your cut, colour, or treatment.'}
              </p>
            </div>
            {branches.length > 1 && (
              <div role="group" aria-label={vi ? 'Lọc theo chi nhánh' : 'Filter by branch'} className="segmented">
                <button
                  type="button"
                  aria-pressed={branchFilter === 'ALL'}
                  onClick={() => setBranchFilter('ALL')}
                >
                  {vi ? 'Tất cả' : 'All'}
                </button>
                {branches.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={branchFilter === b.id}
                    onClick={() => setBranchFilter(b.id)}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {loading ? (
            <div className="stylist-grid" aria-busy="true">
              {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="skeleton-box" style={{ height: 180 }} aria-hidden="true" />
              ))}
            </div>
          ) : (
            <div className="stylist-grid">
              {shownStylists.map((st) => (
                <StylistCard
                  key={st.id}
                  st={st}
                  branchName={st.branchId ? branchMap.get(st.branchId) : undefined}
                />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 5. Chi nhánh */}
      <section id="chi-nhanh" className="home-band" aria-labelledby="branches-title">
        <div className="container stack-lg">
          <div className="stack-xs">
            <h2 id="branches-title">{vi ? 'Chi nhánh đang mở cửa' : 'Our branches'}</h2>
            <p className="muted text-sm">
              {vi
                ? 'Chọn điểm gần bạn nhất để xem lịch trống và đặt chỗ trực tiếp.'
                : 'Pick the branch closest to you to see live availability.'}
            </p>
          </div>

          {loading ? (
            <div className="branch-grid" aria-busy="true">
              <div className="skeleton-box" style={{ height: 180 }} aria-hidden="true" />
              <div className="skeleton-box" style={{ height: 180 }} aria-hidden="true" />
            </div>
          ) : branches.length === 0 ? (
            <p className="muted">{vi ? 'Chưa có chi nhánh hoạt động.' : 'No branches are currently open.'}</p>
          ) : (
            <div className="branch-grid">
              {branches.map((b) => (
                <article className="branch-card" key={b.id}>
                  <div className="stack-md">
                    <h3>{b.name}</h3>
                    <dl className="branch-meta">
                      <div className="branch-meta__row">
                        <dt>{vi ? 'Địa chỉ' : 'Address'}</dt>
                        <dd>{b.address}</dd>
                      </div>
                      <div className="branch-meta__row">
                        <dt>{t('text080')}</dt>
                        <dd>
                          {b.openTime} - {b.closeTime}
                        </dd>
                      </div>
                      {b.phone && (
                        <div className="branch-meta__row">
                          <dt>{vi ? 'Điện thoại' : 'Phone'}</dt>
                          <dd>
                            <a href={`tel:${b.phone.replace(/\s+/g, '')}`}>{b.phone}</a>
                          </dd>
                        </div>
                      )}
                    </dl>
                  </div>
                  <div>
                    <Link className="btn btn-secondary" to={`/dat-lich?branch=${b.id}`}>
                      {vi ? 'Đặt tại chi nhánh này' : 'Book this branch'}
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 6. Thành viên (Inverse dark architectural band) */}
      <section id="thanh-vien" className="home-band home-band--inverse" aria-labelledby="member-title">
        <div className="container member-grid">
          <div className="stack-md">
            <h2 id="member-title">{t('text230')}</h2>
            <ul className="member-perks">
              <li>
                <strong>{t('text231')}</strong>
                <span className="muted text-sm">{t('text232')}</span>
              </li>
              <li>
                <strong>{t('text233')}</strong>
                <span className="muted text-sm">{t('text234')}</span>
              </li>
              <li>
                <strong>{t('text111')}</strong>
                <span className="muted text-sm">{t('dynamic009', { p0: lockH })}</span>
              </li>
            </ul>
          </div>
          <div className="member-actions">
            <Link to="/dang-ky" className="btn btn-primary btn-lg">
              {t('text235')}
            </Link>
            <Link to="/dang-nhap" className="btn btn-secondary btn-lg">
              {t('text236')}
            </Link>
          </div>
        </div>
      </section>

      {/* 7. Tóm tắt chính sách đặt lịch */}
      <section className="home-band" aria-labelledby="policy-title">
        <div className="container stack-lg">
          <div className="spread spread--end">
            <h2 id="policy-title">{t('text238')}</h2>
            <Link to="/chinh-sach" className="btn-link text-sm">
              {vi ? 'Đọc toàn bộ chính sách' : 'Read full policy'}
            </Link>
          </div>

          <div className="policy-strip">
            <div className="policy-item">
              <div className="policy-figure">
                {lockH} {t('text239')}
              </div>
              <h3>{t('text240')}</h3>
              <p className="muted text-sm">
                {vi
                  ? `Trong vòng ${lockH} giờ trước giờ hẹn, gọi${hotline ? ` ${hotline}` : ' lễ tân'} để được hỗ trợ đổi lịch.`
                  : `Within ${lockH} hours of your slot, call${hotline ? ` ${hotline}` : ' reception'} for changes.`}
              </p>
            </div>

            <div className="policy-item">
              <div className="policy-figure">
                {grace} {t('text241')}
              </div>
              <h3>{t('text242')}</h3>
              <p className="muted text-sm">{t('dynamic010', { p0: grace })}</p>
            </div>

            <div className="policy-item">
              <div className="policy-figure">{depositPct}%</div>
              <h3>{t('text244')}</h3>
              <p className="muted text-sm">{t('text245')}</p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
