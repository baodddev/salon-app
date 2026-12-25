import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api, ApiError } from '@salon/shared/api';
import { useAuth } from '@salon/shared/auth';
import { useLanguage } from '../lib/language';
import { customerError } from '../lib/errors';
import { resolveSalonHotline, useSalonData } from '../lib/salon-data';
import type { Appointment, Complaint, Consultation, CustomerDetail } from '../lib/types';
import ConsultationList from '../components/ConsultationList';
import { Flash, takeFlash } from '../lib/flash';
import WelcomeBanner from '../components/WelcomeBanner';
import AppointmentCard from '../components/AppointmentCard';
import HistoryTable from '../components/HistoryTable';
import ProfileCard from '../components/ProfileCard';
import FeedbackCard from '../components/FeedbackCard';
import GoogleLinkCard from '../components/GoogleLinkCard';

const INACTIVE = ['CANCELLED', 'NO_SHOW', 'COMPLETED'];

export default function Account() {
  const { language, t } = useLanguage();
  const { user, loading: authLoading, logout } = useAuth();
  const { info, branches } = useSalonData();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [appts, setAppts] = useState<Appointment[] | null>(null);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [consults, setConsults] = useState<Consultation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const isCustomer = user?.role === 'CUSTOMER';
  const [flash, setFlashState] = useState<Flash | null>(null);

  useEffect(() => {
    const f = takeFlash();
    if (f) setFlashState(f);
  }, []);

  const loadAppts = useCallback(() => {
    api<Appointment[]>('/appointments/mine')
      .then((list) => {
        setAppts(list);
        setError(null);
      })
      .catch((e: ApiError) => setError(customerError(e, language)));
  }, [language]);

  const loadDetail = useCallback(() => {
    api<CustomerDetail>('/customers/me')
      .then(setDetail)
      .catch((e: ApiError) => setError(customerError(e, language)));
  }, [language]);

  const loadComplaints = useCallback(() => {
    api<Complaint[]>('/complaints/mine')
      .then(setComplaints)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!isCustomer) return;
    loadAppts();
    loadDetail();
    loadComplaints();
    api<Consultation[]>('/consultations/mine')
      .then(setConsults)
      .catch(() => undefined);
  }, [isCustomer, loadAppts, loadDetail, loadComplaints]);

  if (authLoading) return <div className="container page-shell muted">{t('text054')}</div>;
  if (!isCustomer) return <Navigate to="/dang-nhap?next=/tai-khoan" replace />;

  const now = Date.now();
  const upcoming = (appts ?? [])
    .filter((a) => new Date(a.endAt).getTime() > now && !INACTIVE.includes(a.status))
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  const customer = detail?.customer;
  const lockH = info?.cancelLockHours ?? 2;
  const hotline = resolveSalonHotline(info, branches) ?? '';

  return (
    <div className="container page-shell stack-xl">
      <nav aria-label={t('text115')} className="sub-nav">
        <a href="#lich-hen">{t('text116')}</a>
        <a href="#lich-su">{t('text117')}</a>
        <a href="#tu-van">{t('text118')}</a>
        <a href="#ho-so">{t('text119')}</a>
        <a href="#phan-hoi">{t('text051')}</a>
      </nav>

      <div className="spread spread--end">
        <div className="stack-xs">
          <div className="cluster">
            <span className="badge badge--accent">
              {customer?.isMember === false ? t('text120') : t('text121')}
            </span>
            {customer && (
              <span className="text-xs muted tabular">
                {t('text122')}: {customer.code}
              </span>
            )}
          </div>
          <h1>
            {t('text123')}, {customer?.fullName ?? user?.name}
          </h1>
        </div>
        <div className="cluster">
          {customer && !customer.firstVisitPromoUsed && (
            <span className="badge badge--ok">{t('text124')}</span>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              navigate('/');
              window.setTimeout(logout, 0);
            }}
          >
            {t('text006')}
          </button>
        </div>
      </div>

      {flash && (
        <WelcomeBanner kind={flash} lockHours={lockH} onClose={() => setFlashState(null)} />
      )}

      {error && (
        <div className="alert alert--bad" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              loadAppts();
              loadDetail();
            }}
          >
            {language === 'vi' ? 'Thử lại' : 'Try again'}
          </button>
        </div>
      )}

      <section id="lich-hen" className="stack-md" aria-labelledby="upcoming-title">
        <div className="spread">
          <h2 id="upcoming-title">{t('text125')}</h2>
          <Link to="/dat-lich" className="btn btn-primary">
            {t('text126')}
          </Link>
        </div>

        {appts === null ? (
          <div className="skeleton-grid" aria-busy="true">
            <div className="skeleton-box" style={{ height: 140 }} aria-hidden="true" />
            <div className="skeleton-box" style={{ height: 140 }} aria-hidden="true" />
          </div>
        ) : upcoming.length === 0 ? (
          <div className="surface-panel surface-panel--tinted stack-md">
            <p className="muted">{t('text128')}</p>
            <div>
              <Link to="/dat-lich" className="btn btn-primary">
                {t('text129')}
              </Link>
            </div>
          </div>
        ) : (
          <div className="appt-grid">
            {upcoming.map((a) => (
              <AppointmentCard
                key={a.id}
                appt={a}
                lockHours={lockH}
                hotline={hotline}
                onChanged={loadAppts}
              />
            ))}
          </div>
        )}
      </section>

      <div className="account-split">
        <HistoryTable
          invoices={detail?.invoices ?? null}
          appointments={(appts ?? []).filter((a) => a.status === 'COMPLETED' && a.items.length > 0)}
        />
        <div className="stack-lg">
          {customer && <ProfileCard customer={customer} onSaved={loadDetail} />}
          {user && <GoogleLinkCard linked={!!user.googleLinked} />}
          <FeedbackCard
            invoices={detail?.invoices ?? []}
            complaints={complaints}
            onSent={loadComplaints}
          />
        </div>
      </div>

      <ConsultationList items={consults} />
    </div>
  );
}
